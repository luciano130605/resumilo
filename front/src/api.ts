const BASE = (import.meta.env.VITE_API_URL ?? "http://localhost:4000").replace(/\/$/, "");
const KEY = "resumilo.token";

export type User = { id: string; email: string; name: string };
export type Topic = { categoria: string; tema: string; texto?: string; pista?: string };
export type Meta = { exits: number; awaySecs: number; pastes: number; bigInserts: number; keys: number };
export type SubView = { startedAt: string; deadline: string; submitted: boolean; late: boolean; text?: string; meta?: Meta | null };
export type Result = {
  userId: string; calidad: number; fidelidad: number; sintesis: number; claridad: number;
  sospechaIA: number; motivoIA: string; comentario: string; mejora: string; puntos: number;
};
export type RoundView = { n: number; topic: Topic; grading: "none" | "running" | "done" | "error"; results: Result[] | null; subs: Record<string, SubView> };
export type Settings = { rounds: number; mins: number; mode: "texto" | "investiga" };
export type GameView = {
  code: string; hostId: string; status: "lobby" | "playing" | "finished"; settings: Settings; generating: boolean; topicError: string; aiKey: { provider: "claude" | "gpt" | "gemini" } | null;
  players: { userId: string; name: string; score: number }[]; rounds: RoundView[]; me: string; serverNow: string;
};
export type GameSummary = { code: string; status: GameView["status"]; round: number; rounds: number; players: string[]; updatedAt: string; mine: boolean };
export type Provider = "claude" | "gpt" | "gemini";
export type KeysView = { keys: { provider: Provider; hint: string; savedAt: string }[]; unlockedUntil: string | null };
export const PROVIDER_NAME: Record<Provider, string> = { claude: "Claude (Anthropic)", gpt: "GPT (OpenAI)", gemini: "Gemini (Google)" };

export const token = {
  get: () => localStorage.getItem(KEY),
  set: (t: string) => localStorage.setItem(KEY, t),
  clear: () => localStorage.removeItem(KEY),
};

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const t = token.get();
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("No hay conexión con el servidor. Probá de nuevo en un rato.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? "Algo falló.", res.status);
  return data as T;
}
