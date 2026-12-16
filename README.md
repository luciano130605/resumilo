# Resumilo

Juego de resúmenes contra reloj. Sale un tema al azar (efecto Mandela, el experimento ruso del sueño, leyendas urbanas, misterios de internet…), cada jugador lo resume desde su celular y la IA (Claude, GPT o Gemini) corrige: nota, comentario y una estimación de si el resumen parece escrito por una IA. Buscar en Google vale; usar una IA, no. Pegar texto está bloqueado.

- **Cuentas:** entrás con tu mail y un código de 6 números que te llega por mail. Sin contraseñas.
- **Partidas:** se crea una sala con código de 6 caracteres y un link `/j/CODIGO` para compartir. Hasta 8 jugadores.
- **Clave de IA por partida:** quien crea la partida carga su clave de OpenAI, Anthropic o Gemini. Sirve solo para esa partida y sus jugadores. Ver "La clave de IA" más abajo.
- **"Parece IA" es una estimación, no una prueba.** Escribir bien no es motivo para sospechar.

## Estructura

| Carpeta | Qué es | Dónde vive |
|---|---|---|
| `front/` | Vite + React + TypeScript | Vercel |
| `back/` | Node + Express + TypeScript, MongoDB, Claude, GPT o Gemini, Resend | Render (`render.yaml`) |

## Correrlo en tu compu

Necesitás Node 20 o más y una base de MongoDB (local o un cluster gratis de Atlas).

```bash
# Backend
cd back
cp .env.example .env      # completá MONGODB_URI
npm install
npm run dev               # http://localhost:4000

# Front (otra terminal)
cd front
cp .env.example .env
npm install
npm run dev               # http://localhost:5173
```

Sin `RESEND_API_KEY`, el código de login se imprime en la consola del backend.

## Variables del backend

| Variable | Para qué |
|---|---|
| `MONGODB_URI` | Conexión a MongoDB. Los datos van a la base `resumilo` (cambiala con `MONGODB_DB`) |
| `AUTH_SECRET` | Frase larga al azar para proteger códigos y sesiones (Render la genera sola) |
| `FRONT_URL` | URL del front, para CORS. Podés poner varias separadas por coma |
| `KEYS_SECRET` | Frase larga al azar para cifrar las claves de IA de las partidas (Render la genera sola; si falta, se deriva de `AUTH_SECRET`) |
| `ANTHROPIC_MODEL` | Modelo de Claude. Por defecto `claude-opus-5-5` |
| `OPENAI_MODEL` | Modelo de GPT. Por defecto `gpt-6.2-sol` |
| `GEMINI_MODEL` | Modelo de Gemini. Por defecto `gemini-3.8-flash` |
| `RESEND_API_KEY` | Clave de Resend para mandar los mails |
| `MAIL_FROM` | Remitente, con un dominio verificado en Resend |

El front usa `VITE_API_URL` con la URL del backend.

## Cómo se puntúa

Nota general × 10. Si "parece IA" da 70% o más, se divide por dos. Cada intento de pegar resta 2 (hasta −10). Salir de la página a buscar no resta.

## La clave de IA

- La carga quien crea la partida, en la sala. El servidor la prueba listando modelos (no gasta saldo) y la guarda cifrada con AES-256-GCM, atada al código de la partida.
- Nunca vuelve al navegador: los demás jugadores solo ven si hay clave y de qué IA es. No se escribe en los logs.
- Se borra sola cuando termina la partida, a las 6 horas de cargada, o cuando quien la cargó toca Borrar.
- Lo que queda: el servidor la descifra para usarla, así que quien maneje el servidor podría leerla. Conviene usar una clave aparte, con límite de gasto, y revocarla si hace falta.

Las llamadas a Claude usan salidas estructuradas y el respaldo automático del servidor ante rechazos (`fallbacks: "default"`).
