import type { StoredKey, ProfileKey, Provider } from "./keys.js";
import { MongoClient, type Db, type ObjectId } from "mongodb";
import { env } from "./env.js";

export type User = { _id: ObjectId; email: string; name: string; createdAt: Date; keys?: Partial<Record<Provider, ProfileKey>> };
export type LoginCode = { email: string; codeHash: string; attempts: number; expiresAt: Date; createdAt: Date; purpose?: "keys" };
export type Session = { tokenHash: string; userId: ObjectId; expiresAt: Date; createdAt: Date; keysUntil?: Date };

export type Topic = { categoria: string; tema: string; texto?: string; pista?: string };
export type Meta = { exits: number; awaySecs: number; pastes: number; bigInserts: number; keys: number };
export type Sub = { startedAt: Date; deadline: Date; text?: string; submittedAt?: Date; late?: boolean; meta?: Meta };
export type Result = {
  userId: string; calidad: number; fidelidad: number; sintesis: number; claridad: number;
  sospechaIA: number; motivoIA: string; comentario: string; mejora: string; puntos: number;
};
export type Round = {
  n: number; topic: Topic; subs: Record<string, Sub>;
  grading: "none" | "running" | "done" | "error"; gradingAt?: Date; results?: Result[]; createdAt: Date;
};
export type Player = { userId: string; name: string; score: number; joinedAt: Date };
export type Game = {
  _id: ObjectId; code: string; hostId: string; status: "lobby" | "playing" | "finished";
  settings: { rounds: number; mins: number; mode: "texto" | "investiga" };
  players: Player[]; rounds: Round[]; generating: boolean; topicError?: string; aiKey?: StoredKey; createdAt: Date; updatedAt: Date;
};

let db: Db;

export async function connect() {
  const client = new MongoClient(env.mongoUri);
  await client.connect();
  db = client.db(process.env.MONGODB_DB ?? "resumilo");
  await Promise.all([
    col.users().createIndex({ email: 1 }, { unique: true }),
    col.codes().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    col.codes().createIndex({ email: 1, createdAt: -1 }),
    col.sessions().createIndex({ tokenHash: 1 }, { unique: true }),
    col.sessions().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    col.games().createIndex({ code: 1 }, { unique: true }),
    col.games().createIndex({ "players.userId": 1, updatedAt: -1 }),
  ]);
  return client;
}

export const col = {
  users: () => db.collection<User>("users"),
  codes: () => db.collection<LoginCode>("login_codes"),
  sessions: () => db.collection<Session>("sessions"),
  games: () => db.collection<Game>("games"),
};
