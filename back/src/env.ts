export const env = {
  port: Number(process.env.PORT ?? 4000),
  mongoUri: process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/resumilo",
  authSecret: process.env.AUTH_SECRET ?? "dev-secret",
  frontUrl: process.env.FRONT_URL ?? "http://localhost:5173",
  model: process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5",
  anthropicKey: process.env.ANTHROPIC_API_KEY ?? "",
  openaiKey: process.env.OPENAI_API_KEY ?? "",
  openaiModel: process.env.OPENAI_MODEL ?? "gpt-6.2-sol",
  aiProvider: process.env.AI_PROVIDER ?? "",
  resendKey: process.env.RESEND_API_KEY ?? "",
  mailFrom: process.env.MAIL_FROM ?? "Resumilo <codigo@lucianodelapena.com>",
  isProd: process.env.NODE_ENV === "production",
};

if (env.isProd && env.authSecret === "dev-secret") {
  throw new Error("Falta AUTH_SECRET en producción");
}
