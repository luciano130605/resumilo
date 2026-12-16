import crypto from "node:crypto";
import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { ObjectId } from "mongodb";
import { col, type User } from "./db.js";
import { env } from "./env.js";
import { sendLoginCode } from "./mail.js";

const CODE_TTL_MIN = 10;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;
const SESSION_DAYS = 60;

const hash = (v: string) => crypto.createHmac("sha256", env.authSecret).update(v).digest("hex");
const cleanEmail = (e: string) => e.trim().toLowerCase();
const publicUser = (u: User) => ({ id: u._id.toHexString(), email: u.email, name: u.name });

export type AuthedRequest = Request & { user: User };

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const token = req.header("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Tenés que entrar con tu mail." });
  const session = await col.sessions().findOne({ tokenHash: hash(token), expiresAt: { $gt: new Date() } });
  const user = session && (await col.users().findOne({ _id: session.userId }));
  if (!user) return res.status(401).json({ error: "Tu sesión venció. Entrá de nuevo." });
  (req as AuthedRequest).user = user;
  next();
}

export const authRouter = Router();

authRouter.post("/start", async (req, res) => {
  const parsed = z.object({ email: z.string().email().max(200) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Ese mail no parece válido." });
  const email = cleanEmail(parsed.data.email);
  const recent = await col.codes().countDocuments({ email, createdAt: { $gt: new Date(Date.now() - 3600_000) } });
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
    { email, expiresAt: { $gt: new Date() } },
    { $inc: { attempts: 1 } },
    { sort: { createdAt: -1 }, returnDocument: "after" },
  );
  if (!entry) return res.status(400).json({ error: "El código venció. Pedí uno nuevo." });
  if (entry.attempts > MAX_ATTEMPTS) return res.status(429).json({ error: "Muchos intentos. Pedí un código nuevo." });
  const ok = crypto.timingSafeEqual(Buffer.from(entry.codeHash), Buffer.from(hash(`${email}:${parsed.data.code}`)));
  if (!ok) return res.status(400).json({ error: "El código no coincide." });
  await col.codes().deleteMany({ email });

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
