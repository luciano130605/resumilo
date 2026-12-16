import crypto from "node:crypto";
import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { ObjectId } from "mongodb";
import { col, type User } from "./db.js";
import { env } from "./env.js";
import { sendLoginCode } from "./mail.js";
import { providerOf, check, sealProfile, openProfile, type Provider } from "./keys.js";

const CODE_TTL_MIN = 10;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;
const SESSION_DAYS = 60;

const hash = (v: string) => crypto.createHmac("sha256", env.authSecret).update(v).digest("hex");
const cleanEmail = (e: string) => e.trim().toLowerCase();
const publicUser = (u: User) => ({ id: u._id.toHexString(), email: u.email, name: u.name });

export type AuthedRequest = Request & { user: User; tokenHash: string; keysUntil?: Date };

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const token = req.header("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Tenés que entrar con tu mail." });
  const session = await col.sessions().findOne({ tokenHash: hash(token), expiresAt: { $gt: new Date() } });
  const user = session && (await col.users().findOne({ _id: session.userId }));
  if (!user) return res.status(401).json({ error: "Tu sesión venció. Entrá de nuevo." });
  Object.assign(req, { user, tokenHash: session.tokenHash, keysUntil: session.keysUntil });
  next();
}

export const authRouter = Router();

authRouter.post("/start", async (req, res) => {
  const parsed = z.object({ email: z.string().email().max(200) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Ese mail no parece válido." });
  const email = cleanEmail(parsed.data.email);
  const recent = await col.codes().countDocuments({ email, purpose: { $exists: false }, createdAt: { $gt: new Date(Date.now() - 3600_000) } });
  if (recent >= MAX_CODES_PER_HOUR) return res.status(429).json({ error: "Pediste muchos códigos. Probá en un rato." });
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await col.codes().insertOne({
    email, codeHash: hash(`${email}:${code}`), attempts: 0,
    expiresAt: new Date(Date.now() + CODE_TTL_MIN * 60_000), createdAt: new Date(),
  });
  try {
    await sendLoginCode(email, code);
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: "No pudimos mandar el mail. Probá de nuevo." });
  }
  res.json({ ok: true });
});

authRouter.post("/verify", async (req, res) => {
  const parsed = z.object({ email: z.string().email(), code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "El código tiene 6 números." });
  const email = cleanEmail(parsed.data.email);
  const entry = await col.codes().findOneAndUpdate(
    { email, purpose: { $exists: false }, expiresAt: { $gt: new Date() } },
    { $inc: { attempts: 1 } },
    { sort: { createdAt: -1 }, returnDocument: "after" },
  );
  if (!entry) return res.status(400).json({ error: "El código venció. Pedí uno nuevo." });
  if (entry.attempts > MAX_ATTEMPTS) return res.status(429).json({ error: "Muchos intentos. Pedí un código nuevo." });
  const ok = crypto.timingSafeEqual(Buffer.from(entry.codeHash), Buffer.from(hash(`${email}:${parsed.data.code}`)));
  if (!ok) return res.status(400).json({ error: "El código no coincide." });
  await col.codes().deleteMany({ email, purpose: { $exists: false } });

  const user = await col.users().findOneAndUpdate(
    { email },
    { $setOnInsert: { email, name: "", createdAt: new Date() } },
    { upsert: true, returnDocument: "after" },
  );
  const token = crypto.randomBytes(32).toString("base64url");
  await col.sessions().insertOne({
    tokenHash: hash(token), userId: user!._id,
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86400_000), createdAt: new Date(),
  });
  res.json({ token, user: publicUser(user!) });
});

authRouter.post("/logout", async (req, res) => {
  const token = req.header("authorization")?.replace(/^Bearer\s+/i, "");
  if (token) await col.sessions().deleteOne({ tokenHash: hash(token) });
  res.json({ ok: true });
});

authRouter.get("/me", requireUser, (req, res) => res.json({ user: publicUser((req as AuthedRequest).user) }));

authRouter.patch("/me", requireUser, async (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(20) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Poné un nombre de hasta 20 letras." });
  const u = (req as AuthedRequest).user;
  await col.users().updateOne({ _id: new ObjectId(u._id) }, { $set: { name: parsed.data.name } });
  await col.games().updateMany(
    { "players.userId": u._id.toHexString(), status: { $ne: "finished" } },
    { $set: { "players.$[p].name": parsed.data.name } },
    { arrayFilters: [{ "p.userId": u._id.toHexString() }] },
  );
  res.json({ user: { ...publicUser(u), name: parsed.data.name } });
});

// --- Claves de IA guardadas en el perfil ---
// Para guardar, ver o cambiar una clave hay que pedir un código por mail. Con el código
// queda desbloqueado 10 minutos solo en esta sesión. Usarla en una partida no pide código
// porque la clave pasa del perfil a la partida dentro del servidor, sin ir al navegador.
const UNLOCK_MIN = 10;
const PROVIDERS = ["claude", "gpt", "gemini"] as const;
const unlocked = (req: Request) => {
  const until = (req as AuthedRequest).keysUntil;
  return !!until && +new Date(until) > Date.now();
};
const keysView = (req: Request, u: User) => ({
  keys: PROVIDERS.filter((p) => u.keys?.[p]).map((p) => ({ provider: p, hint: u.keys![p]!.hint, savedAt: u.keys![p]!.savedAt })),
  unlockedUntil: unlocked(req) ? (req as AuthedRequest).keysUntil : null,
});

authRouter.get("/keys", requireUser, (req, res) => res.json(keysView(req, (req as AuthedRequest).user)));

authRouter.post("/keys/code", requireUser, async (req, res) => {
  const u = (req as AuthedRequest).user;
  const recent = await col.codes().countDocuments({ email: u.email, purpose: "keys", createdAt: { $gt: new Date(Date.now() - 3600_000) } });
  if (recent >= MAX_CODES_PER_HOUR) return res.status(429).json({ error: "Pediste muchos códigos. Probá en un rato." });
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await col.codes().insertOne({
    email: u.email, purpose: "keys", codeHash: hash(`keys:${u.email}:${code}`), attempts: 0,
    expiresAt: new Date(Date.now() + CODE_TTL_MIN * 60_000), createdAt: new Date(),
  });
  try {
    await sendLoginCode(u.email, code, true);
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: "No pudimos mandar el mail. Probá de nuevo." });
  }
  res.json({ ok: true });
});

authRouter.post("/keys/unlock", requireUser, async (req, res) => {
  const parsed = z.object({ code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "El código tiene 6 números." });
  const r = req as AuthedRequest;
  const entry = await col.codes().findOneAndUpdate(
    { email: r.user.email, purpose: "keys", expiresAt: { $gt: new Date() } },
    { $inc: { attempts: 1 } },
    { sort: { createdAt: -1 }, returnDocument: "after" },
  );
  if (!entry) return res.status(400).json({ error: "El código venció. Pedí uno nuevo." });
  if (entry.attempts > MAX_ATTEMPTS) return res.status(429).json({ error: "Muchos intentos. Pedí un código nuevo." });
  const ok = crypto.timingSafeEqual(Buffer.from(entry.codeHash), Buffer.from(hash(`keys:${r.user.email}:${parsed.data.code}`)));
  if (!ok) return res.status(400).json({ error: "El código no coincide." });
  await col.codes().deleteMany({ email: r.user.email, purpose: "keys" });
  r.keysUntil = new Date(Date.now() + UNLOCK_MIN * 60_000);
  await col.sessions().updateOne({ tokenHash: r.tokenHash }, { $set: { keysUntil: r.keysUntil } });
  res.json(keysView(req, r.user));
});

authRouter.post("/keys/lock", requireUser, async (req, res) => {
  const r = req as AuthedRequest;
  r.keysUntil = undefined;
  await col.sessions().updateOne({ tokenHash: r.tokenHash }, { $unset: { keysUntil: "" } });
  res.json(keysView(req, r.user));
});

authRouter.put("/keys", requireUser, async (req, res) => {
  if (!unlocked(req)) return res.status(403).json({ error: "Pedí el código por mail para guardar claves." });
  const parsed = z.object({ key: z.string().trim().min(20).max(300) }).safeParse(req.body);
  const key = parsed.success ? parsed.data.key : "";
  const provider = providerOf(key);
  if (!provider) return res.status(400).json({ error: "Eso no tiene forma de clave de IA. Tiene que empezar con sk- (OpenAI), sk-ant- (Anthropic), o AIza o AQ. (Gemini, de Google AI Studio)." });
  const ok = await check({ provider, key });
  if (ok === "invalid") return res.status(400).json({ error: "La clave no es válida. Revisala y probá de nuevo." });
  if (ok === "unknown") return res.status(502).json({ error: "No pudimos comprobar la clave. Probá de nuevo en un rato." });
  const u = (req as AuthedRequest).user;
  const sealed = sealProfile(key, provider, u._id.toHexString());
  await col.users().updateOne({ _id: u._id }, { $set: { [`keys.${provider}`]: sealed } });
  res.json(keysView(req, { ...u, keys: { ...u.keys, [provider]: sealed } }));
});

authRouter.post("/keys/:provider/reveal", requireUser, (req, res) => {
  if (!unlocked(req)) return res.status(403).json({ error: "Pedí el código por mail para ver la clave." });
  const p = req.params.provider as Provider;
  const u = (req as AuthedRequest).user;
  const cred = PROVIDERS.includes(p) ? openProfile(u.keys?.[p], u._id.toHexString()) : null;
  if (!cred) return res.status(404).json({ error: "No tenés esa clave guardada." });
  res.set("Cache-Control", "no-store").json({ key: cred.key });
});

// Borrar no pide código: sacar una clave nunca expone nada.
authRouter.delete("/keys/:provider", requireUser, async (req, res) => {
  const p = req.params.provider as Provider;
  if (!PROVIDERS.includes(p)) return res.status(404).json({ error: "No tenés esa clave guardada." });
  const u = (req as AuthedRequest).user;
  await col.users().updateOne({ _id: u._id }, { $unset: { [`keys.${p}`]: "" } });
  const keys = { ...u.keys }; delete keys[p];
  res.json(keysView(req, { ...u, keys }));
});
