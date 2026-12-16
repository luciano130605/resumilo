import crypto from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { env } from "./env.js";

// Claves de IA por partida. Se guardan cifradas (AES-256-GCM) con una llave que vive
// solo en el servidor, atadas al código de la partida, y nunca se devuelven al navegador.
export type Provider = "claude" | "gpt" | "gemini";
export type StoredKey = { provider: Provider; iv: string; tag: string; data: string; expiresAt: Date };
// Clave guardada en el perfil: misma cifra, atada al id del usuario y sin vencimiento.
export type ProfileKey = { provider: Provider; iv: string; tag: string; data: string; hint: string; savedAt: Date };
export type Cred = { provider: Provider; key: string };

export const KEY_TTL_MS = 6 * 60 * 60_000;

const master = Buffer.from(crypto.hkdfSync("sha256", env.keysSecret || env.authSecret, "resumilo", "api-keys-v1", 32));

export function providerOf(key: string): Provider | null {
  if (/^sk-ant-[\w-]{20,}$/.test(key)) return "claude";
  if (/^sk-[\w-]{20,}$/.test(key)) return "gpt";
  // Google AI Studio da claves AIza… (viejas) o AQ.… (las nuevas).
  if (/^AIza[\w-]{30,}$/.test(key) || /^AQ\.[\w.-]{20,}$/.test(key)) return "gemini";
  return null;
}

export function seal(key: string, provider: Provider, code: string): StoredKey {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", master, iv);
  c.setAAD(Buffer.from(code));
  const data = Buffer.concat([c.update(key, "utf8"), c.final()]);
  return { provider, iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64"), expiresAt: new Date(Date.now() + KEY_TTL_MS) };
}

export function open(k: StoredKey | undefined, code: string): Cred | null {
  if (!k || +new Date(k.expiresAt) < Date.now()) return null;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", master, Buffer.from(k.iv, "base64"));
    d.setAAD(Buffer.from(code));
    d.setAuthTag(Buffer.from(k.tag, "base64"));
    return { provider: k.provider, key: Buffer.concat([d.update(Buffer.from(k.data, "base64")), d.final()]).toString("utf8") };
  } catch {
    return null;
  }
}

export function sealProfile(key: string, provider: Provider, userId: string): ProfileKey {
  const { iv, tag, data } = seal(key, provider, `user:${userId}`);
  return { provider, iv, tag, data, hint: key.slice(-4), savedAt: new Date() };
}

export function openProfile(k: ProfileKey | undefined, userId: string): Cred | null {
  return k ? open({ ...k, expiresAt: new Date(Date.now() + 60_000) }, `user:${userId}`) : null;
}

// Comprueba la clave con un pedido que no gasta saldo (listar modelos).
export async function check(c: Cred): Promise<"ok" | "invalid" | "unknown"> {
  try {
    const opts = { apiKey: c.key, timeout: 10_000, maxRetries: 0 };
    if (c.provider === "claude") await new Anthropic(opts).models.list({ limit: 1 });
    else if (c.provider === "gpt") await new OpenAI(opts).models.list();
    else {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
        headers: { "x-goog-api-key": c.key }, signal: AbortSignal.timeout(10_000),
      });
      // Google responde 400 (API_KEY_INVALID) a una clave mala.
      if (r.status === 400 || r.status === 401 || r.status === 403) return "invalid";
      if (!r.ok) return "unknown";
    }
    return "ok";
  } catch (e: any) {
    return e?.status === 401 || e?.status === 403 ? "invalid" : "unknown";
  }
}

// Para los logs: nunca imprimir una clave, ni siquiera enmascarada.
export function safeErr(e: unknown) {
  const m = e instanceof Error ? `${(e as any).status ?? ""} ${e.message}`.trim() : String(e);
  return m.replace(/sk-[\w*.-]+/g, "sk-…").replace(/AIza[\w-]+/g, "AIza…").replace(/AQ\.[\w.-]+/g, "AQ.…").slice(0, 300);
}
