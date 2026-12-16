import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, token, PROVIDER_NAME, type GameSummary, type GameView, type KeysView, type Meta, type Provider, type Result, type Settings, type User } from "./api";
import { Art } from "./Art";
import { InstallCard } from "./install";

// --- Rutas simples: "/", "/j/CODIGO" (link para unirse) y "/p/CODIGO" (partida) ---
function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    addEventListener("popstate", on);
    return () => removeEventListener("popstate", on);
  }, []);
  const go = useCallback((p: string, replace = false) => {
    if (replace) history.replaceState(null, "", p); else history.pushState(null, "", p);
    setPath(p);
    scrollTo(0, 0);
  }, []);
  return [path, go] as const;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : "Algo falló.");

export function App() {
  const [path, go] = usePath();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!token.get()) { setReady(true); return; }
    api<{ user: User }>("/auth/me")
      .then((r) => setUser(r.user))
      .catch((e) => { if (e instanceof ApiError && e.status === 401) token.clear(); })
      .finally(() => setReady(true));
  }, []);

  const logout = async () => {
    await api("/auth/logout", "POST").catch(() => {});
    token.clear();
    setUser(null);
    go("/", true);
  };

  if (!ready) return <div className="full center"><div className="spin" /></div>;
  if (!user) return <Login onDone={setUser} joining={/^\/[jp]\//.test(path)} />;
  if (!user.name) return <NameStep user={user} onDone={setUser} />;

  const m = path.match(/^\/([jp])\/([A-Za-z0-9]{6})$/);
  if (m) return <GameScreen key={m[2]} code={m[2].toUpperCase()} autoJoin={m[1] === "j"} user={user} go={go} />;
  if (path === "/claves") return <Keys user={user} go={go} />;
  return <Home user={user} go={go} logout={logout} />;
}

// --- Login con mail y código ---
function Login({ onDone, joining }: { onDone: (u: User) => void; joining: boolean }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true); setErr("");
    try { await api("/auth/start", "POST", { email }); setStep("code"); setCode(""); }
    catch (x) { setErr(msg(x)); }
    setBusy(false);
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const r = await api<{ token: string; user: User }>("/auth/verify", "POST", { email, code });
      token.set(r.token);
      onDone(r.user);
    } catch (x) { setErr(msg(x)); setBusy(false); }
  };

  return (
    <>
      <header className="hero"><div className="wrap">
        <h1><mark>Resumilo</mark></h1>
        <p className="lead">{joining ? "Te invitaron a una partida. Entrá con tu mail y te sumamos." : "Sale un tema al azar, cada uno lo resume desde su celu contra reloj y la IA corrige."}</p>
        <Art />
      </div></header>
      <main><div className="wrap">
        {err && <div className="err" role="alert">{err}</div>}
        {step === "email" ? (
          <form className="card stack" onSubmit={send}>
            <label className="lbl" htmlFor="em">Tu mail</label>
            <input id="em" className="field" type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="vos@mail.com" />
            <button className="big" disabled={busy}>{busy ? "Mandando…" : "Mandame el código"}</button>
            <p className="note">Te llega un código de 6 números. No hay contraseñas.</p>
          </form>
        ) : (
          <form className="card stack" onSubmit={verify}>
            <label className="lbl" htmlFor="cd">Código que te llegó a {email}</label>
            <input id="cd" className="field code-in" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
            <button className="big" disabled={busy || code.length !== 6}>{busy ? "Entrando…" : "Entrar"}</button>
            <div className="top">
              <button type="button" className="link" onClick={() => setStep("email")}>Cambiar mail</button>
              <button type="button" className="link" onClick={() => send()} disabled={busy}>Mandar otro código</button>
            </div>
            <p className="note">Si no aparece, mirá en spam o promociones.</p>
          </form>
        )}
      </div></main>
    </>
  );
}

function NameStep({ user, onDone }: { user: User; onDone: (u: User) => void }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try { const r = await api<{ user: User }>("/auth/me", "PATCH", { name }); onDone(r.user); }
    catch (x) { setErr(msg(x)); }
  };
  return (
    <div className="full">
      <div className="band"><div className="wrap"><h2>¿Cómo te llamamos?</h2><p className="lead">Es el nombre que ven los demás en la partida.</p></div></div>
      <main><div className="wrap">
        {err && <div className="err" role="alert">{err}</div>}
        <form className="card stack" onSubmit={save}>
          <input className="field" required maxLength={20} value={name} onChange={(e) => setName(e.target.value)} placeholder={user.email.split("@")[0]} autoFocus />
          <button className="big" disabled={!name.trim()}>Listo</button>
        </form>
      </div></main>
    </div>
  );
}

// --- Inicio: crear, unirse, mis partidas ---
function Seg<T extends string | number>({ value, opts, onChange, two }: { value: T; opts: [T, string][]; onChange: (v: T) => void; two?: boolean }) {
  return (
    <div className={"seg" + (two ? " two" : "")}>
      {opts.map(([v, t]) => <button type="button" key={String(v)} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}
    </div>
  );
}

function Home({ user, go, logout }: { user: User; go: (p: string) => void; logout: () => void }) {
  const [settings, setSettings] = useState<Settings>({ rounds: 3, mins: 3, mode: "texto" });
  const [join, setJoin] = useState("");
  const [games, setGames] = useState<GameSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => { api<{ games: GameSummary[] }>("/games").then((r) => setGames(r.games)).catch(() => {}); }, []);

  const create = async () => {
    setBusy(true); setErr("");
    try { const r = await api<{ code: string }>("/games", "POST", settings); go(`/p/${r.code}`); }
    catch (x) { setErr(msg(x)); setBusy(false); }
  };
  const joinGo = (e: React.FormEvent) => {
    e.preventDefault();
    const c = join.trim().toUpperCase().replace(/.*\/[JP]\//, "");
    if (/^[A-Z0-9]{6}$/.test(c)) go(`/j/${c}`); else setErr("El código tiene 6 letras y números.");
  };

  const remove = async (g: GameSummary) => {
    if (!confirm(`¿Borrar la partida ${g.code}? Se borra para todos, con sus resultados y su clave de IA.`)) return;
    setErr("");
    try { await api(`/games/${g.code}`, "DELETE"); setGames((gs) => gs.filter((x) => x.code !== g.code)); }
    catch (x) { setErr(msg(x)); }
  };
  const status = (g: GameSummary) => g.status === "lobby" ? "En la sala" : g.status === "finished" ? "Terminada" : `Ronda ${g.round} de ${g.rounds}`;

  return (
    <>
      <header className="hero"><div className="wrap">
        <h1><mark>Resumilo</mark></h1>
        <p className="lead">Sale un tema al azar, cada uno lo resume desde su celu contra reloj y la IA corrige.</p>
        <Art />
      </div></header>
      <main><div className="wrap">
        {err && <div className="err" role="alert">{err}</div>}
        <InstallCard />
        <form className="card stack" onSubmit={joinGo}>
          <p className="lbl">Unirme con código o link</p>
          <input className="field code-in" value={join} onChange={(e) => setJoin(e.target.value)} placeholder="ABC123" autoCapitalize="characters" />
          <button className="big" disabled={!join.trim()}>Unirme</button>
        </form>

        <section className="card stack">
          <p className="lbl">Nueva partida</p>
          <Seg two value={settings.mode} onChange={(mode) => setSettings({ ...settings, mode })} opts={[["texto", "Leé y resumí"], ["investiga", "Investigá"]]} />
          <p className="note" style={{ marginTop: 0 }}>{settings.mode === "texto" ? "Sale un texto corto sobre el tema y lo resumen con sus palabras." : "Sale solo el tema: buscan en Google y lo cuentan con sus palabras."}</p>
          <p className="lbl">Rondas</p>
          <Seg value={settings.rounds} onChange={(rounds) => setSettings({ ...settings, rounds })} opts={[[1, "1"], [3, "3"], [5, "5"]]} />
          <p className="lbl">Tiempo para escribir</p>
          <Seg value={settings.mins} onChange={(mins) => setSettings({ ...settings, mins })} opts={[[2, "2 min"], [3, "3 min"], [5, "5 min"]]} />
          <button className="big" onClick={create} disabled={busy}>{busy ? "Creando…" : "Crear partida"}</button>
          <p className="note">Se vale buscar en Google. Usar una IA, no. Pegar texto está bloqueado y la IA estima si un resumen parece de IA, pero es una estimación, no una prueba.</p>
        </section>

        {games.length > 0 && (
          <section className="card">
            <p className="lbl">Mis partidas</p>
            <div className="glist">
              {games.map((g) => (
                <div key={g.code} className="grow-wrap">
                  <button className="grow" onClick={() => go(`/p/${g.code}`)}>
                    <span>{g.players.join(", ")}<small>{status(g)} · {g.code}</small></span><span aria-hidden="true">›</span>
                  </button>
                  {g.mine && <button className="del" onClick={() => remove(g)} aria-label={`Borrar la partida ${g.code}`}>Borrar</button>}
                </div>
              ))}
            </div>
          </section>
        )}
        <p className="me"><button className="link" onClick={() => go("/claves")}>Mis claves de IA</button></p>
        <p className="me" style={{ marginTop: 0 }}><button className="link" onClick={logout}>Cerrar sesión ({user.email})</button></p>
      </div></main>
    </>
  );
}

// --- Partida ---
function GameScreen({ code, autoJoin, user, go }: { code: string; autoJoin: boolean; user: User; go: (p: string, r?: boolean) => void }) {
  const [game, setGame] = useState<GameView | null>(null);
  const [joined, setJoined] = useState(false);
  const [err, setErr] = useState("");
  const [offset, setOffset] = useState(0);
  const triedJoin = useRef(false);

  const take = useCallback((g: GameView) => { setGame(g); setOffset(+new Date(g.serverNow) - Date.now()); }, []);

  const load = useCallback(async () => {
    try {
      const r = await api<{ game: GameView; joined: boolean }>(`/games/${code}`);
      take(r.game); setJoined(r.joined); setErr("");
      return r;
    } catch (x) { setErr(msg(x)); return null; }
  }, [code, take]);

  const doJoin = useCallback(async () => {
    try { await api(`/games/${code}/join`, "POST"); go(`/p/${code}`, true); await load(); }
    catch (x) { setErr(msg(x)); }
  }, [code, go, load]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const r = await load();
      if (alive && r && !r.joined && autoJoin && !triedJoin.current) { triedJoin.current = true; await doJoin(); }
    })();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 2000);
    const back = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", back);
    return () => { alive = false; clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [load, doJoin, autoJoin]);

  const act = async (path: string, body?: unknown) => {
    try { const r = await api<{ game?: GameView }>(`/games/${code}/${path}`, "POST", body); if (r.game) take(r.game); else load(); }
    catch (x) { setErr(msg(x)); }
  };

  if (!game) return (
    <div className="full center"><div>
      {err ? <><p className="err">{err}</p><button className="big" onClick={() => go("/")}>Volver al inicio</button></> : <div className="spin" />}
    </div></div>
  );

  const isHost = game.hostId === user.id;
  const round = game.rounds[game.rounds.length - 1];
  const name = (id: string) => game.players.find((p) => p.userId === id)?.name ?? "Alguien";
  const hostName = name(game.hostId);
  const shown = err || game.topicError;
  const needKey = isHost && game.status !== "finished" && !game.aiKey;
  const errBox = (shown || (needKey && game.status !== "lobby")) && <>
    {shown && <div className="err" role="alert">{shown}</div>}
    {needKey && game.status !== "lobby" && <KeyCard game={game} onSaved={take} />}
  </>;

  if (!joined) return (
    <Band title="Te invitaron a jugar" sub={`Partida de ${hostName} · ${game.players.length} jugando`} go={go}>
      {errBox}
      <button className="big" onClick={doJoin}>Unirme a la partida</button>
    </Band>
  );

  if (game.status === "lobby") return <Lobby game={game} isHost={isHost} hostName={hostName} go={go} err={errBox} onStart={() => act("start")} keyCard={isHost ? <KeyCard game={game} onSaved={take} /> : null} />;

  if (!round || game.generating) return <Waiting title="Buscando un tema…" sub="La IA está eligiendo algo para resumir." go={go} err={errBox} />;

  const mine = round.subs[user.id];
  const now = Date.now() + offset;

  if (round.grading === "none") {
    if (!mine) return <TopicStart game={game} round={round.n} topic={round.topic} err={errBox} go={go} onStart={() => act("write")} />;
    if (!mine.submitted && +new Date(mine.deadline) + 20_000 > now) {
      return <Writing key={`${code}-${round.n}`} code={code} roundN={round.n} total={game.settings.rounds} topic={round.topic} deadline={+new Date(mine.deadline)} mins={game.settings.mins} offset={offset} err={errBox}
        onSubmit={(text, meta) => act("submit", { text, meta })} />;
    }
    const pending = game.players.filter((p) => !round.subs[p.userId]?.submitted);
    return (
      <Waiting title="Listo, entregaste" sub={pending.length ? `Falta${pending.length > 1 ? "n" : ""} ${pending.map((p) => p.name).join(", ")}.` : "Ya entregaron todos."} go={go} err={errBox}>
        <PlayerDots game={game} round={round} />
        {isHost && pending.length > 0 && <button className="ghost" style={{ marginTop: 14, width: "100%" }} onClick={() => act("close")}>Cerrar la ronda y corregir ya</button>}
      </Waiting>
    );
  }

  if (round.grading === "running") return <Waiting title="La IA está corrigiendo…" sub="Lee todos los resúmenes y estima si alguno parece de IA." go={go} err={errBox} />;

  if (round.grading === "error") return (
    <Waiting title="No se pudo corregir" sub={isHost ? "Pasa a veces. Probá de nuevo." : `Esperá que ${hostName} lo reintente.`} go={go} err={errBox} spin={false}>
      {isHost && <button className="big" style={{ marginTop: 14 }} onClick={() => act("regrade")}>Reintentar corrección</button>}
    </Waiting>
  );

  return <Results game={game} round={round} isHost={isHost} hostName={hostName} me={user.id} go={go} err={errBox} onNext={() => act("next")} />;
}

function Band({ title, sub, go, children }: { title: string; sub?: string; go: (p: string) => void; children?: React.ReactNode }) {
  return (
    <div className="full">
      <div className="band"><div className="wrap">
        <div className="topbar"><button onClick={() => go("/")}>‹ Inicio</button></div>
        <h2 style={{ marginTop: 12 }}>{title}</h2>{sub && <p className="lead">{sub}</p>}
      </div></div>
      <main><div className="wrap">{children}</div></main>
    </div>
  );
}

function Waiting({ title, sub, go, err, children, spin = true }: { title: string; sub?: string; go: (p: string) => void; err?: React.ReactNode; children?: React.ReactNode; spin?: boolean }) {
  return (
    <Band title={title} sub={sub} go={go}>
      {err}
      <div className="card" style={{ textAlign: "center" }}>{spin && <div className="spin" />}{children}</div>
    </Band>
  );
}

// --- Mis claves de IA: guardadas cifradas en el perfil; ver o cambiar pide código por mail ---
function Keys({ user, go }: { user: User; go: (p: string) => void }) {
  const [v, setV] = useState<KeysView | null>(null);
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [key, setKey] = useState("");
  const [shown, setShown] = useState<Partial<Record<Provider, string>>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [, tick] = useState(0);

  useEffect(() => { api<KeysView>("/auth/keys").then(setV).catch((x) => setErr(msg(x))); }, []);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 15_000); return () => clearInterval(t); }, []);
  const open = !!v?.unlockedUntil && +new Date(v.unlockedUntil) > Date.now();
  useEffect(() => { if (!open) setShown({}); }, [open]);

  const run = async (f: () => Promise<void>) => {
    setBusy(true); setErr("");
    try { await f(); } catch (x) { setErr(msg(x)); } finally { setBusy(false); }
  };
  const ask = () => run(async () => { await api("/auth/keys/code", "POST"); setSent(true); });
  const unlock = (e: React.FormEvent) => { e.preventDefault(); run(async () => { setV(await api<KeysView>("/auth/keys/unlock", "POST", { code })); setCode(""); setSent(false); }); };
  const lock = () => run(async () => { setV(await api<KeysView>("/auth/keys/lock", "POST")); });
  const save = (e: React.FormEvent) => { e.preventDefault(); run(async () => { setV(await api<KeysView>("/auth/keys", "PUT", { key: key.trim() })); setKey(""); }); };
  const reveal = (p: Provider) => run(async () => { const r = await api<{ key: string }>(`/auth/keys/${p}/reveal`, "POST"); setShown((s) => ({ ...s, [p]: r.key })); });
  const remove = (p: Provider) => {
    if (!confirm(`¿Borrar tu clave de ${PROVIDER_NAME[p]} del perfil? Las partidas que ya la usan no cambian.`)) return;
    run(async () => { setV(await api<KeysView>(`/auth/keys/${p}`, "DELETE")); });
  };

  return (
    <Band title="Mis claves de IA" sub="Guardalas una vez y usalas en tus partidas sin volver a pegarlas." go={go}>
      {err && <div className="err" role="alert">{err}</div>}
      {!v ? <div className="card" style={{ textAlign: "center" }}><div className="spin" /></div> : <>
        <section className="card">
          <p className="lbl">Guardadas</p>
          {v.keys.length === 0 && <p className="note" style={{ marginTop: 0 }}>Todavía no guardaste ninguna.</p>}
          <div className="glist">
            {v.keys.map((k) => (
              <div key={k.provider} className="krow">
                <div className="keyok"><span>{PROVIDER_NAME[k.provider]}<small>{shown[k.provider] ? "" : `Termina en …${k.hint}`}</small></span>
                  <span className="kact">
                    {open && (shown[k.provider]
                      ? <button className="link" onClick={() => setShown((s) => ({ ...s, [k.provider]: undefined }))}>Ocultar</button>
                      : <button className="link" disabled={busy} onClick={() => reveal(k.provider)}>Ver</button>)}
                    <button className="link" disabled={busy} onClick={() => remove(k.provider)}>Borrar</button>
                  </span></div>
                {shown[k.provider] && <input className="field mono" readOnly value={shown[k.provider]} onFocus={(e) => e.target.select()} aria-label={`Clave de ${PROVIDER_NAME[k.provider]}`} />}
              </div>
            ))}
          </div>
        </section>

        {open ? (
          <form className="card stack" autoComplete="off" onSubmit={save}>
            <label className="lbl" htmlFor="nk">Guardar o cambiar una clave</label>
            <input id="nk" className="field" type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} value={key}
              onChange={(e) => setKey(e.target.value)} placeholder="sk-…, sk-ant-…, AIza… o AQ.…" />
            <button className="big" disabled={busy || key.trim().length < 20}>{busy ? "Comprobando…" : "Guardar en mi perfil"}</button>
            <p className="note">Si ya tenés una de ese proveedor, la reemplaza. Podés ver y cambiar claves hasta las {new Date(v.unlockedUntil!).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })}. <button type="button" className="link" onClick={lock}>Bloquear ahora</button></p>
          </form>
        ) : sent ? (
          <form className="card stack" onSubmit={unlock}>
            <label className="lbl" htmlFor="kc">Código que te mandamos a {user.email}</label>
            <input id="kc" className="field code-in" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
            <button className="big" disabled={busy || code.length !== 6}>{busy ? "Comprobando…" : "Desbloquear"}</button>
            <button type="button" className="link" onClick={ask} disabled={busy}>Mandar otro código</button>
          </form>
        ) : (
          <section className="card stack">
            <p className="note" style={{ marginTop: 0 }}>Para guardar, ver o cambiar una clave te mandamos un código a {user.email}. Usarlas en una partida no pide código.</p>
            <button className="big" onClick={ask} disabled={busy}>{busy ? "Mandando…" : "Mandarme el código"}</button>
          </section>
        )}
        <p className="note">Se guardan cifradas y nunca se muestran a otros jugadores. Al usarla en una partida, la clave se copia dentro del servidor y no pasa por tu navegador.</p>
      </>}
    </Band>
  );
}

function KeyCard({ game, onSaved }: { game: GameView; onSaved: (g: GameView) => void }) {
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState<KeysView["keys"]>([]);
  useEffect(() => { api<KeysView>("/auth/keys").then((r) => setSaved(r.keys)).catch(() => {}); }, []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const call = async (method: string, body?: unknown) => {
    setBusy(true); setErr("");
    try { const r = await api<{ game: GameView }>(`/games/${game.code}/key`, method, body); setKey(""); onSaved(r.game); }
    catch (x) { setErr(msg(x)); }
    finally { setBusy(false); }
  };
  if (game.aiKey) return (
    <section className="card">
      <p className="lbl">Clave de IA de la partida</p>
      <div className="keyok"><span>Cargada: {PROVIDER_NAME[game.aiKey.provider]}</span>
        <button className="link" disabled={busy} onClick={() => call("DELETE")}>Borrar</button></div>
      {err && <p className="warn">{err}</p>}
      <p className="note">Solo la usa esta partida. Se borra sola al terminar o a las 6 horas.</p>
    </section>
  );
  return (
    <form className="card stack" autoComplete="off" onSubmit={(e) => { e.preventDefault(); call("POST", { key: key.trim() }); }}>
      <label className="lbl" htmlFor="ak">Clave de IA de la partida</label>
      {err && <div className="err" role="alert">{err}</div>}
      {saved.length > 0 && <>
        {saved.map((k) => <button type="button" key={k.provider} className="big" disabled={busy} onClick={() => call("POST", { saved: k.provider })}>
          {busy ? "Comprobando…" : `Usar mi clave de ${PROVIDER_NAME[k.provider].split(" ")[0]} (…${k.hint})`}</button>)}
        <p className="note" style={{ marginTop: 0 }}>Sale de tu perfil y se copia a la partida dentro del servidor. O pegá otra:</p>
      </>}
      <input id="ak" className="field" type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} value={key}
        onChange={(e) => setKey(e.target.value)} placeholder="sk-…, sk-ant-…, AIza… o AQ.…" />
      <button className="big" disabled={busy || key.trim().length < 20}>{busy ? "Comprobando…" : "Guardar clave"}</button>
      <p className="note">De OpenAI, Anthropic o Gemini. Se guarda cifrada, nadie de la partida la ve y se borra sola al terminar o a las 6 horas. Las rondas gastan de tu saldo.</p>
    </form>
  );
}

function Lobby({ game, isHost, hostName, go, err, onStart, keyCard }: { game: GameView; isHost: boolean; hostName: string; go: (p: string) => void; err: React.ReactNode; onStart: () => void; keyCard: React.ReactNode }) {
  const link = `${location.origin}/j/${game.code}`;
  const [copied, setCopied] = useState(false);
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: "Resumilo", text: `Sumate a mi partida de Resumilo (código ${game.code})`, url: link }); return; } catch { /* cancelado */ } }
    await navigator.clipboard?.writeText(link);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };
  const s = game.settings;
  return (
    <Band title="Sala de espera" sub={`${s.mode === "texto" ? "Leé y resumí" : "Investigá"} · ${s.rounds} ronda${s.rounds > 1 ? "s" : ""} · ${s.mins} min`} go={go}>
      {err}
      <section className="card">
        <p className="lbl">Código de la partida</p>
        <div className="bigcode">{game.code}</div>
        <button className="ghost" style={{ width: "100%" }} onClick={share}>{copied ? "¡Link copiado!" : "Compartir link"}</button>
      </section>
      <section className="card">
        <p className="lbl">Jugadores ({game.players.length}/8)</p>
        {game.players.map((p) => <div className="pl" key={p.userId}><span><span className="dot on" />{p.name}</span>{p.userId === game.hostId && <small>arma la partida</small>}</div>)}
      </section>
      {keyCard}
      {isHost
        ? <button className="big" disabled={game.players.length < 2 || game.generating || !game.aiKey} onClick={onStart}>{game.players.length < 2 ? "Esperando que alguien se sume" : !game.aiKey ? "Falta la clave de IA" : game.generating ? "Buscando un tema…" : "Arrancar"}</button>
        : <p className="note" style={{ textAlign: "center" }}>{game.aiKey ? `Juegan con la clave de IA de ${hostName}. Cuando estén todos, arranca la partida.` : `Esperando que ${hostName} cargue la clave de IA de la partida.`}</p>}
    </Band>
  );
}

function TopicStart({ game, round, topic, err, go, onStart }: { game: GameView; round: number; topic: GameView["rounds"][number]["topic"]; err: React.ReactNode; go: (p: string) => void; onStart: () => void }) {
  return (
    <Band title={topic.tema} sub={`Ronda ${round} de ${game.settings.rounds} · ${topic.categoria}`} go={go}>
      {err}
      <section className="card">
        <p className="hand" style={{ margin: "0 0 8px" }}>{game.settings.mode === "texto" ? "Leé el texto y resumilo" : "Investigá y contalo"}</p>
        <p style={{ margin: 0 }}>Tenés {game.settings.mins} minutos desde que tocás el botón. {game.settings.mode === "texto" ? "El texto queda a mano mientras escribís." : "Podés buscar en Google, pero no usar una IA."} Pegar está bloqueado.</p>
        {topic.pista && game.settings.mode !== "texto" && <p className="note">Qué cubrir: {topic.pista}</p>}
      </section>
      <button className="big" onClick={onStart}>Empezar a escribir</button>
    </Band>
  );
}

function Writing({ code, roundN, total, topic, deadline, mins, offset, err, onSubmit }: {
  code: string; roundN: number; total: number; topic: GameView["rounds"][number]["topic"]; deadline: number; mins: number; offset: number; err: React.ReactNode;
  onSubmit: (text: string, meta: Meta) => void;
}) {
  const key = `resumilo.draft.${code}.${roundN}`;
  const [text, setText] = useState(() => localStorage.getItem(key) ?? "");
  const [left, setLeft] = useState(() => deadline - (Date.now() + offset));
  const [sent, setSent] = useState(false);
  const [pasteMsg, setPasteMsg] = useState(false);
  const meta = useRef<Meta>({ exits: 0, awaySecs: 0, pastes: 0, bigInserts: 0, keys: 0 });
  const awayAt = useRef<number | null>(null);
  const textRef = useRef(text);
  textRef.current = text;

  const submit = useCallback(() => {
    if (sent) return;
    setSent(true);
    localStorage.removeItem(key);
    onSubmit(textRef.current, { ...meta.current });
  }, [sent, key, onSubmit]);

  useEffect(() => { localStorage.setItem(key, text); }, [key, text]);

  useEffect(() => {
    const t = setInterval(() => {
      const l = deadline - (Date.now() + offset);
      setLeft(l);
      if (l <= 0) submit();
    }, 500);
    return () => clearInterval(t);
  }, [deadline, offset, submit]);

  useEffect(() => {
    const vis = () => {
      if (document.visibilityState === "hidden") { meta.current.exits++; awayAt.current = Date.now(); }
      else if (awayAt.current) { meta.current.awaySecs += Math.round((Date.now() - awayAt.current) / 1000); awayAt.current = null; }
    };
    document.addEventListener("visibilitychange", vis);
    return () => document.removeEventListener("visibilitychange", vis);
  }, []);

  const secs = Math.max(0, Math.ceil(left / 1000));
  const pct = Math.max(0, Math.min(100, (left / (mins * 60_000)) * 100));

  return (
    <div className="full">
      <div className="band"><div className="wrap">
        <div className="top"><span className="chip">Ronda {roundN} de {total}</span><span className="clock" aria-live="off">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</span></div>
        <h2 style={{ marginTop: 10, fontSize: 24 }}>{topic.tema}</h2>
        <div className={"timer" + (secs <= 30 ? " low" : "")}><i style={{ width: `${pct}%` }} /></div>
      </div></div>
      <main style={{ flex: 1 }}><div className="wrap">
        {err}
        {topic.texto && (
          <details className="card" open>
            <summary>Texto para resumir</summary>
            <div className="src">{topic.texto.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}</div>
          </details>
        )}
        <label className="lbl" htmlFor="tx">Tu resumen</label>
        <textarea id="tx" value={text} disabled={sent} placeholder="Con tus palabras…"
          onPaste={(e) => { e.preventDefault(); meta.current.pastes++; setPasteMsg(true); }}
          onDrop={(e) => { e.preventDefault(); meta.current.pastes++; setPasteMsg(true); }}
          onKeyDown={() => { meta.current.keys++; }}
          onChange={(e) => { const v = e.target.value; if (v.length - textRef.current.length > 40) meta.current.bigInserts++; setText(v); }} />
        <div className="meta"><span>{text.trim() ? text.trim().split(/\s+/).length : 0} palabras</span>{pasteMsg && <span className="warn">Pegar no vale: resta puntos</span>}</div>
      </div></main>
      <div className="foot"><div className="wrap"><button className="big" onClick={submit} disabled={sent}>{sent ? "Entregando…" : "Entregar"}</button></div></div>
    </div>
  );
}

function PlayerDots({ game, round }: { game: GameView; round: GameView["rounds"][number] }) {
  return (
    <div style={{ textAlign: "start" }}>
      {game.players.map((p) => <div className="pl" key={p.userId}><span><span className={"dot" + (round.subs[p.userId]?.submitted ? " on" : "")} />{p.name}</span><small>{round.subs[p.userId]?.submitted ? "entregó" : round.subs[p.userId] ? "escribiendo" : "todavía no arrancó"}</small></div>)}
    </div>
  );
}

function Bar({ label, v, max = 10, ai }: { label: string; v: number; max?: number; ai?: boolean }) {
  return <div className={"bar" + (ai ? " ai" : "")}><span>{label}</span><span className="t"><i style={{ width: `${(v / max) * 100}%` }} /></span><span>{ai ? `${Math.round(v)}%` : v.toFixed(1)}</span></div>;
}

function Results({ game, round, isHost, hostName, me, go, err, onNext }: {
  game: GameView; round: GameView["rounds"][number]; isHost: boolean; hostName: string; me: string; go: (p: string) => void; err: React.ReactNode; onNext: () => void;
}) {
  const finished = game.status === "finished";
  const results = [...(round.results ?? [])].sort((a, b) => b.puntos - a.puntos);
  const board = [...game.players].sort((a, b) => b.score - a.score);
  const name = (id: string) => game.players.find((p) => p.userId === id)?.name ?? "Alguien";
  return (
    <div className="full">
      <div className="band"><div className="wrap">
        <div className="topbar"><button onClick={() => go("/")}>‹ Inicio</button><span>Ronda {round.n} de {game.settings.rounds}</span></div>
        <h2 style={{ marginTop: 12 }}>{!finished ? "Resultados de la ronda" : board.length > 1 && board[1].score === board[0]?.score ? (board[0].score === 0 ? "Nadie sumó puntos" : "¡Empate!") : `¡Ganó ${board[0]?.name}!`}</h2>
        <p className="lead">{round.topic.tema}</p>
      </div></div>
      <main><div className="wrap">
        {err}
        <section className="card">
          <p className="lbl">{finished ? "Tabla final" : "Tabla"}</p>
          <div className="board">{board.map((p, i) => <div className="brow" key={p.userId}><b>{i + 1}</b><span className="n">{p.name}{p.userId === me ? " (vos)" : ""}</span><span className="p">{p.score}</span></div>)}</div>
        </section>
        <div className="res">
          {results.map((r: Result) => {
            const sub = round.subs[r.userId];
            return (
              <article className="rc" key={r.userId}>
                <header><span className="nm">{name(r.userId)}</span><span className="pts">{r.puntos}<small> pts</small></span></header>
                {sub?.text ? (
                  <>
                    <div style={{ marginTop: 8 }}>
                      {r.sospechaIA >= 70 && <span className="tag bad">Parece IA</span>}
                      {(sub.meta?.pastes ?? 0) > 0 && <span className="tag bad">Intentó pegar {sub.meta!.pastes}</span>}
                      {(sub.meta?.exits ?? 0) > 0 && <span className="tag">Salió a buscar {sub.meta!.exits} {sub.meta!.exits === 1 ? "vez" : "veces"}</span>}
                      {sub.late && <span className="tag bad">Fuera de tiempo</span>}
                    </div>
                    <div className="bars">
                      <Bar label="Calidad" v={r.calidad} /><Bar label="Fidelidad" v={r.fidelidad} /><Bar label="Síntesis" v={r.sintesis} /><Bar label="Claridad" v={r.claridad} />
                      <Bar label="Parece IA" v={r.sospechaIA} max={100} ai />
                    </div>
                    <p>{r.comentario}</p>
                    {r.mejora && <p className="note">Para mejorar: {r.mejora}</p>}
                    {r.motivoIA && <p className="note">Sobre la IA: {r.motivoIA}</p>}
                    <details><summary className="note">Ver resumen</summary><p className="quote">{sub.text}</p></details>
                  </>
                ) : <p className="note">No entregó esta ronda.</p>}
              </article>
            );
          })}
        </div>
        <p className="note">"Parece IA" es una estimación de la IA, no una prueba.</p>
      </div></main>
      <div className="foot"><div className="wrap">
        {finished ? <button className="big" onClick={() => go("/")}>Volver al inicio</button>
          : isHost ? <button className="big" onClick={onNext}>Siguiente ronda</button>
          : <p className="note" style={{ textAlign: "center", margin: 0 }}>{hostName} pasa a la siguiente ronda.</p>}
      </div></div>
    </div>
  );
}
