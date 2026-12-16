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
ant auth login            # o poné ANTHROPIC_API_KEY en .env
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
| `MONGODB_URI` | Conexión a MongoDB (incluí el nombre de la base, por ejemplo `/resumilo`) |
| `AUTH_SECRET` | Frase larga al azar para proteger códigos y sesiones (Render la genera sola) |
| `FRONT_URL` | URL del front, para CORS. Podés poner varias separadas por coma |
| `ANTHROPIC_API_KEY` | Clave de la API de Anthropic (se cobra por uso) |
| `ANTHROPIC_MODEL` | Por defecto `claude-opus-5-5` |
| `RESEND_API_KEY` | Clave de Resend para mandar los mails |
| `MAIL_FROM` | Remitente, con un dominio verificado en Resend |

El front usa `VITE_API_URL` con la URL del backend.

## Cómo se puntúa

Nota general × 10. Si "parece IA" da 70% o más, se divide por dos. Cada intento de pegar resta 2 (hasta −10). Salir de la página a buscar no resta.

Las llamadas a Claude usan salidas estructuradas y el respaldo automático del servidor ante rechazos (`fallbacks: "default"`).
