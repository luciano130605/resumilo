import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { col, type Game, type Round, type Result } from "./db.js";
import { requireUser, type AuthedRequest } from "./auth.js";
import { makeTopic, grade } from "./ai.js";

const MAX_PLAYERS = 8;
const GRACE_MS = 20_000;
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const newCode = () => Array.from({ length: 6 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
const uid = (req: unknown) => (req as unknown as AuthedRequest).user._id.toHexString();
const current = (g: Game): Round | undefined => g.rounds[g.rounds.length - 1];

// Puntos: nota x10, mitad si "parece IA" da 70% o más, -2 por intento de pegar (hasta -10).
function points(calidad: number, ia: number, pastes: number) {
  let p = Math.round(calidad * 10);
  if (ia >= 70) p = Math.round(p / 2);
  return Math.max(0, p - Math.min(10, pastes * 2));
}

// Lo que ve cada jugador: los textos ajenos se muestran recién cuando la ronda está corregida.
function view(g: Game, me: string) {
  return {
    code: g.code, hostId: g.hostId, status: g.status, settings: g.settings, generating: g.generating, topicError: g.topicError ?? "",
    players: g.players.map(({ userId, name, score }) => ({ userId, name, score })),
    rounds: g.rounds.map((r) => ({
      n: r.n, topic: r.topic, grading: r.grading, results: r.results ?? null,
      subs: Object.fromEntries(Object.entries(r.subs).map(([id, s]) => [id, {
        startedAt: s.startedAt, deadline: s.deadline, submitted: !!s.submittedAt, late: !!s.late,
        ...(id === me || r.grading === "done" ? { text: s.text ?? "", meta: s.meta ?? null } : {}),
      }])),
    })),
    me, serverNow: new Date(),
  };
}

async function load(code: string) {
  return col.games().findOne({ code: code.toUpperCase() });
}

async function newRound(code: string) {
  const locked = await col.games().findOneAndUpdate(
    { code, generating: false },
    { $set: { generating: true, updatedAt: new Date() }, $unset: { topicError: "" } },
    { returnDocument: "after" },
  );
  if (!locked) return;
  try {
    const topic = await makeTopic(locked.settings.mode, locked.rounds.map((r) => r.topic.tema));
    const round: Round = { n: locked.rounds.length + 1, topic, subs: {}, grading: "none", createdAt: new Date() };
    await col.games().updateOne({ code }, { $push: { rounds: round }, $set: { generating: false, status: "playing", updatedAt: new Date() } });
  } catch (e) {
    console.error("No se pudo generar el tema", e);
    // Sin esto, quien arranca la partida no ve nada y parece colgada.
    await col.games().updateOne({ code }, { $set: { generating: false, topicError: "La IA no respondió y no salió el tema. Probá de nuevo; si sigue, revisá que la clave de IA tenga saldo." } });
  }
}

// Cuando todos entregaron (o se les venció el tiempo), corrige una sola vez.
async function maybeGrade(g: Game, force = false) {
  const r = current(g);
  if (!r || r.grading !== "none") return;
  const now = Date.now();
  // Quien entró con la ronda empezada, o nunca abrió el tema, no frena la corrección para siempre.
  const idleLimit = +r.createdAt + g.settings.mins * 60_000 + 90_000;
  const allDone = g.players.every((p) => {
    const s = r.subs[p.userId];
    if (!s) return +p.joinedAt > +r.createdAt || now > idleLimit;
    return s.submittedAt || +s.deadline + GRACE_MS < now;
  });
  if (!allDone && !force) return;
  const idx = g.rounds.length - 1;
  const locked = await col.games().findOneAndUpdate(
    { code: g.code, [`rounds.${idx}.grading`]: "none" },
    { $set: { [`rounds.${idx}.grading`]: "running", updatedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!locked) return;
  const round = locked.rounds[idx];
  const entries = locked.players.map((player) => ({ player, sub: round.subs[player.userId] }));
  try {
    const graded = await grade(round.topic, locked.settings.mins, entries);
    const results: Result[] = entries.map(({ player, sub }, i) => {
      const x = graded[i];
      const clamp = (v: number | undefined, max: number) => Math.max(0, Math.min(max, Number(v) || 0));
      const calidad = clamp(x?.calidad, 10), ia = clamp(x?.sospechaIA, 100);
      if (!sub?.text) return { userId: player.userId, calidad: 0, fidelidad: 0, sintesis: 0, claridad: 0, sospechaIA: 0, motivoIA: "", comentario: "No entregó esta ronda.", mejora: "", puntos: 0 };
      return {
        userId: player.userId, calidad, fidelidad: clamp(x?.fidelidad, 10), sintesis: clamp(x?.sintesis, 10),
        claridad: clamp(x?.claridad, 10), sospechaIA: ia, motivoIA: x?.motivoIA ?? "", comentario: x?.comentario ?? "",
        mejora: x?.mejora ?? "", puntos: points(calidad, ia, sub.meta?.pastes ?? 0),
      };
    });
    const fresh = await load(g.code);
    const players = (fresh ?? locked).players.map((p) => ({ ...p, score: p.score + (results.find((x) => x.userId === p.userId)?.puntos ?? 0) }));
    const last = locked.rounds.length >= locked.settings.rounds;
    await col.games().updateOne({ code: g.code }, {
      $set: { [`rounds.${idx}.grading`]: "done", [`rounds.${idx}.results`]: results, players,
        ...(last ? { status: "finished" as const } : {}), updatedAt: new Date() },
    });
  } catch (e) {
    console.error("No se pudo corregir", e);
    await col.games().updateOne({ code: g.code }, { $set: { [`rounds.${idx}.grading`]: "error", updatedAt: new Date() } });
  }
}

export const gamesRouter = Router();
gamesRouter.use(requireUser);

gamesRouter.post("/", async (req, res) => {
  const parsed = z.object({
    rounds: z.union([z.literal(1), z.literal(3), z.literal(5)]),
    mins: z.union([z.literal(2), z.literal(3), z.literal(5)]),
    mode: z.enum(["texto", "investiga"]),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Revisá las opciones de la partida." });
  const u = (req as unknown as AuthedRequest).user;
  for (let i = 0; i < 5; i++) {
    const game: Omit<Game, "_id"> = {
      code: newCode(), hostId: uid(req), status: "lobby", settings: parsed.data,
      players: [{ userId: uid(req), name: u.name || "Jugador", score: 0, joinedAt: new Date() }],
      rounds: [], generating: false, createdAt: new Date(), updatedAt: new Date(),
    };
    try {
      await col.games().insertOne(game as Game);
      return res.json({ code: game.code });
    } catch (e: any) {
      if (e?.code !== 11000) throw e;
    }
  }
  res.status(500).json({ error: "No se pudo crear la partida." });
});

gamesRouter.get("/", async (req, res) => {
  const games = await col.games().find({ "players.userId": uid(req) }).sort({ updatedAt: -1 }).limit(20).toArray();
  res.json({ games: games.map((g) => ({
    code: g.code, status: g.status, round: g.rounds.length, rounds: g.settings.rounds,
    players: g.players.map((p) => p.name), updatedAt: g.updatedAt,
  })) });
});

gamesRouter.get("/:code", async (req, res) => {
  const g = await load(req.params.code);
  if (!g) return res.status(404).json({ error: "No existe una partida con ese código." });
  const me = uid(req);
  if (g.status === "playing") void maybeGrade(g);
  res.json({ game: view(g, me), joined: g.players.some((p) => p.userId === me) });
});

gamesRouter.post("/:code/join", async (req, res) => {
  const u = (req as unknown as AuthedRequest).user;
  const me = uid(req);
  const code = req.params.code.toUpperCase();
  const g = await load(code);
  if (!g) return res.status(404).json({ error: "No existe una partida con ese código." });
  if (g.players.some((p) => p.userId === me)) return res.json({ ok: true });
  if (g.status === "finished") return res.status(409).json({ error: "Esa partida ya terminó." });
  const r = await col.games().updateOne(
    { code, "players.userId": { $ne: me }, [`players.${MAX_PLAYERS - 1}`]: { $exists: false } },
    { $push: { players: { userId: me, name: u.name || "Jugador", score: 0, joinedAt: new Date() } }, $set: { updatedAt: new Date() } },
  );
  if (!r.modifiedCount) return res.status(409).json({ error: "La partida está llena." });
  res.json({ ok: true });
});

gamesRouter.post("/:code/start", async (req, res) => {
  const g = await load(req.params.code);
  if (!g) return res.status(404).json({ error: "No existe esa partida." });
  if (g.hostId !== uid(req)) return res.status(403).json({ error: "Solo quien creó la partida puede arrancarla." });
  if (g.status !== "lobby") return res.json({ ok: true });
  if (g.players.length < 2) return res.status(409).json({ error: "Hace falta al menos otra persona." });
  void newRound(g.code);
  res.json({ ok: true });
});

gamesRouter.post("/:code/next", async (req, res) => {
  const g = await load(req.params.code);
  if (!g) return res.status(404).json({ error: "No existe esa partida." });
  if (g.hostId !== uid(req)) return res.status(403).json({ error: "Solo quien creó la partida puede pasar de ronda." });
  const r = current(g);
  if (!r || !["done", "error"].includes(r.grading) || g.rounds.length >= g.settings.rounds) {
    return res.status(409).json({ error: "Todavía no se puede pasar de ronda." });
  }
  void newRound(g.code);
  res.json({ ok: true });
});

gamesRouter.post("/:code/regrade", async (req, res) => {
  const g = await load(req.params.code);
  if (!g) return res.status(404).json({ error: "No existe esa partida." });
  const idx = g.rounds.length - 1;
  if (g.hostId !== uid(req) || current(g)?.grading !== "error") return res.status(409).json({ error: "No hace falta." });
  await col.games().updateOne({ code: g.code }, { $set: { [`rounds.${idx}.grading`]: "none" } });
  const fresh = await load(g.code);
  if (fresh) void maybeGrade(fresh, true);
  res.json({ ok: true });
});

gamesRouter.post("/:code/close", async (req, res) => {
  const g = await load(req.params.code);
  if (!g) return res.status(404).json({ error: "No existe esa partida." });
  if (g.hostId !== uid(req)) return res.status(403).json({ error: "Solo quien creó la partida puede cerrar la ronda." });
  void maybeGrade(g, true);
  res.json({ ok: true });
});

gamesRouter.post("/:code/write", async (req, res) => {
  const me = uid(req);
  const g = await load(req.params.code);
  if (!g || !g.players.some((p) => p.userId === me)) return res.status(404).json({ error: "No estás en esa partida." });
  const r = current(g);
  if (!r || r.grading !== "none") return res.status(409).json({ error: "Esta ronda ya cerró." });
  const idx = g.rounds.length - 1;
  if (!r.subs[me]) {
    const now = new Date();
    await col.games().updateOne(
      { code: g.code, [`rounds.${idx}.subs.${me}`]: { $exists: false } },
      { $set: { [`rounds.${idx}.subs.${me}`]: { startedAt: now, deadline: new Date(+now + g.settings.mins * 60_000) }, updatedAt: now } },
    );
  }
  const fresh = await load(g.code);
  res.json({ game: view(fresh!, me) });
});

gamesRouter.post("/:code/submit", async (req, res) => {
  const parsed = z.object({
    text: z.string().max(6000),
    meta: z.object({
      exits: z.number().int().min(0).max(999), awaySecs: z.number().int().min(0).max(99999),
      pastes: z.number().int().min(0).max(999), bigInserts: z.number().int().min(0).max(999), keys: z.number().int().min(0).max(99999),
    }),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Datos inválidos." });
  const me = uid(req);
  const g = await load(req.params.code);
  const r = g && current(g);
  const s = r?.subs[me];
  if (!g || !r || !s) return res.status(409).json({ error: "No arrancaste esta ronda." });
  if (s.submittedAt || r.grading !== "none") return res.json({ game: view(g, me) });
  const idx = g.rounds.length - 1;
  const now = new Date();
  const late = +now > +s.deadline + GRACE_MS;
  await col.games().updateOne({ code: g.code }, { $set: {
    [`rounds.${idx}.subs.${me}.text`]: late ? "" : parsed.data.text.trim(),
    [`rounds.${idx}.subs.${me}.meta`]: parsed.data.meta,
    [`rounds.${idx}.subs.${me}.submittedAt`]: now,
    [`rounds.${idx}.subs.${me}.late`]: late,
    updatedAt: now,
  } });
  const fresh = await load(g.code);
  void maybeGrade(fresh!);
  res.json({ game: view(fresh!, me) });
});
