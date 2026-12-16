import express from "express";
import cors from "cors";
import { env } from "./env.js";
import { connect } from "./db.js";
import { authRouter } from "./auth.js";
import { gamesRouter, purgeKeys } from "./games.js";
import { safeErr } from "./keys.js";

const app = express();
app.set("trust proxy", 1);
const origins = new Set([...env.frontUrl.split(",").map((s) => s.trim()), "https://resumilo.lucianodelapena.com"]);
app.use(cors({ origin: [...origins] }));
app.use(express.json({ limit: "64kb" }));

app.get("/health", (_req, res) => res.json({ ok: true }));
app.use("/auth", authRouter);
app.use("/games", gamesRouter);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(safeErr(err));
  res.status(500).json({ error: "Algo falló de nuestro lado." });
});

await connect();
await purgeKeys();
setInterval(() => purgeKeys().catch((e) => console.error("purgeKeys:", safeErr(e))), 10 * 60_000).unref();
app.listen(env.port, () => console.log(`Resumilo back en http://localhost:${env.port}`));
