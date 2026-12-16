# Resumilo

Juego de resúmenes contra reloj. Sale un tema al azar (efecto Mandela, el experimento ruso del sueño, leyendas urbanas, misterios de internet…), cada jugador lo resume desde su celular y Claude corrige: nota, comentario y una estimación de si el resumen parece escrito por una IA. Buscar en Google vale; usar una IA, no. Pegar texto está bloqueado.

- **Cuentas:** entrás con tu mail y un código de 6 números que te llega por mail. Sin contraseñas.
- **Partidas:** se crea una sala con código de 6 caracteres y un link `/j/CODIGO` para compartir. Hasta 8 jugadores.
- **"Parece IA" es una estimación, no una prueba.** Escribir bien no es motivo para sospechar.

## Estructura

| Carpeta | Qué es | Dónde vive |
|---|---|---|
| `front/` | Vite + React + TypeScript | Vercel |
| `back/` | Node + Express + TypeScript, MongoDB, Claude API, Resend | Render (`render.yaml`) |

## Correrlo en tu compu

Necesitás Node 20 o más y una base de MongoDB (local o un cluster gratis de Atlas).

```bash
# Backend
cd back
cp .env.example .env      # completá MONGODB_URI
npm install
# poné ANTHROPIC_API_KEY u OPENAI_API_KEY en .env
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
| `ANTHROPIC_API_KEY` | Clave de la API de Anthropic, para corregir con Claude (se cobra por uso) |
| `ANTHROPIC_MODEL` | Por defecto `claude-opus-5-5` |
| `OPENAI_API_KEY` | Clave de la API de OpenAI, para corregir con GPT (se cobra por uso) |
| `OPENAI_MODEL` | Por defecto `gpt-6.2-sol` |
| `AI_PROVIDER` | Opcional: `claude` o `gpt`, cuál va primero si cargaste las dos claves |

Alcanza con una de las dos claves. Si están las dos, usa primero Claude (o la que diga `AI_PROVIDER`) y si falla prueba con la otra.
| `RESEND_API_KEY` | Clave de Resend para mandar los mails |
| `MAIL_FROM` | Remitente, con un dominio verificado en Resend |

El front usa `VITE_API_URL` con la URL del backend.

## Cómo se puntúa

Nota general × 10. Si "parece IA" da 70% o más, se divide por dos. Cada intento de pegar resta 2 (hasta −10). Salir de la página a buscar no resta.

Las llamadas a Claude usan salidas estructuradas y el respaldo automático del servidor ante rechazos (`fallbacks: "default"`).
