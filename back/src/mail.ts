import { env } from "./env.js";

// Manda el código de acceso con la API de Resend. Sin clave (en tu compu),
// lo imprime en la consola para que puedas probar.
export async function sendLoginCode(email: string, code: string, forKeys = false) {
  if (!env.resendKey) {
    if (env.isProd) throw new Error("Falta RESEND_API_KEY");
    console.log(`[dev] Código para ${email}: ${code}`);
    return;
  }
  const html = `<div style="font-family:Arial,sans-serif;max-width:420px;margin:0 auto;padding:24px;color:#0d1547">
<h1 style="margin:0 0 8px;font-size:28px">Resumilo</h1>
<p style="font-size:16px;margin:0 0 20px">${forKeys ? "Tu código para ver o cambiar tus claves de IA:" : "Tu código para entrar:"}</p>
<p style="font-size:40px;font-weight:800;letter-spacing:8px;background:#ffe23d;border-radius:12px;padding:14px 0;text-align:center;margin:0 0 20px">${code}</p>
<p style="font-size:14px;color:#4b5487;margin:0">Vence en 10 minutos. Si no lo pediste, ignorá este mail${forKeys ? " y no se lo pases a nadie" : ""}.</p></div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.mailFrom,
      to: [email],
      subject: forKeys ? `${code} es tu código para tus claves de Resumilo` : `${code} es tu código de Resumilo`,
      html,
      text: forKeys ? `Tu código para ver o cambiar tus claves de IA en Resumilo es ${code}. Vence en 10 minutos.` : `Tu código para entrar a Resumilo es ${code}. Vence en 10 minutos.`,
    }),
  });
  if (!res.ok) throw new Error(`Resend respondió ${res.status}: ${await res.text()}`);
}
