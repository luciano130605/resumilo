import { useEffect, useState } from "react";

// Instalar Resumilo como app: botón en Android/Chrome, pasos en iPhone/iPad.
type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let deferred: PromptEvent | null = null;
const subs = new Set<() => void>();
if (typeof window !== "undefined") {
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as PromptEvent; subs.forEach((f) => f()); });
  addEventListener("appinstalled", () => { deferred = null; subs.forEach((f) => f()); });
}

const HIDE = "resumilo.install.hidden";
export const standalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export function InstallCard() {
  const [, tick] = useState(0);
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE) === "1");
  useEffect(() => { const f = () => tick((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);

  if (hidden || standalone()) return null;
  const ios = isIOS();
  if (!deferred && !ios) return null;

  const hide = () => { localStorage.setItem(HIDE, "1"); setHidden(true); };
  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const r = await deferred.userChoice.catch(() => null);
    deferred = null; tick((n) => n + 1);
    if (r?.outcome === "accepted") hide();
  };

  return (
    <section className="card install">
      <img src="/icons/icon-192.png" alt="" width="52" height="52" />
      <div className="install-txt">
        <p className="lbl" style={{ margin: 0 }}>Tenelo como app</p>
        {deferred
          ? <p className="note" style={{ margin: "2px 0 10px" }}>Se abre a pantalla completa desde tu inicio, como cualquier app.</p>
          : <p className="note" style={{ margin: "2px 0 10px" }}>En Safari tocá <b>Compartir</b> <span aria-hidden="true">⎋</span> y después <b>Agregar a inicio</b>.</p>}
        <div className="install-act">
          {deferred && <button className="big small" onClick={install}>Instalar</button>}
          <button type="button" className="link" onClick={hide}>Ahora no</button>
        </div>
      </div>
    </section>
  );
}

export function registerSW() {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
}
