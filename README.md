# AURIX — Music Without Limits

Premium minimalist monochrome music streaming and real-time collaborative listening platform.

## Architecture Overview

- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS v4, Motion (Framer Motion), Zustand, Lucide React, and `vite-plugin-pwa` (Workbox offline caching).
- **Audio Engine**: Singleton `AudioPlayerService` using a single shared HTML5 `HTMLAudioElement`, Web Media Session API (lock-screen & hardware media controls), queue persistence, and resume position storage.
- **Real-Time Jam Rooms (AURIX JAM)**: Express + WebSocket (`ws` at `/ws/jam`) server-authoritative playback engine with RTT clock-offset estimation, threshold-based drift correction (`>0.85s`), host/participant permissions, voting queue, and real-time chat with spam guards.
- **External Free APIs**:
  - **iTunes Search API** (`/api/external/search`) for real-world music metadata and officially authorized 30-second previews.
  - **LRCLIB** (`/api/lyrics/:trackId`) for real timestamped LRC lyrics when available, alongside original CC-BY 4.0 AURIX tracks.
- **AI Discovery (AURIX Intelligence)**: Server-side Google Gemini (`gemini-4-hydrogen` via `@google/genai`) constrained strictly to verified catalog track IDs, with deterministic metadata-affinity fallback when Gemini is unavailable.
- **Persistence & Database**:
  - Local full-stack persistence via atomic server-side store (`.aurix-data/aurix-db.json`).
  - Complete 26-table PostgreSQL + Row Level Security migration ready at `supabase/migrations/0001_initial_schema.sql` for Supabase Cloud deployment.

## Environment Variables

Copy `.env.example` to `.env` and configure:

- `GEMINI_API_KEY`: Server-side Gemini API key (configured via AI Studio Secrets).
- `APP_URL`: Public application URL.
- `ADMIN_PASSCODE`: Optional server-side administrator passcode (if unset, use the one-time first-run Admin Claim flow in the Admin Console).
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: Optional credentials when deploying the provided SQL migration to Supabase Cloud.

## Scripts

- `npm run dev` — Starts the full-stack Express + WebSocket + Vite middleware server on port `3000`.
- `npm run build` — Builds the production frontend bundle and PWA service worker.
- `npm run start` — Runs the production server (`node server.ts`).
- `npm run lint` — Runs strict TypeScript checks (`tsc --noEmit`).
- `npm test` — Runs `node:test` unit tests for Jam drift sync, LRC lyrics parsing, queue transitions, and AI fallback scoring.

## Key API Endpoints

- `GET /api/catalog` — Hydrates approved tracks, albums, artists, playlists, active Jam rooms, and authenticated user library.
- `POST /api/auth/register` | `POST /api/auth/login` | `POST /api/auth/logout` — Account authentication with `scrypt` password hashing and server-verified Bearer sessions.
- `GET /api/external/search?q=` — Queries iTunes Search API for external metadata & authorized previews.
- `GET /api/lyrics/:trackId` — Fetches verified AURIX or LRCLIB timestamped lyrics.
- `POST /api/playlists`, `PATCH /api/playlists/:id`, `DELETE /api/playlists/:id`, `POST /api/playlists/:id/duplicate` — Playlist CRUD with ownership & collaborative checks.
- `POST /api/jam/rooms`, `GET /api/jam/rooms/by-code/:code`, `WS /ws/jam` — Real-time synchronized Jam Room lifecycle.
- `POST /api/ai/recommend` — Server-side Gemini AI recommendation endpoint with catalog-only validation and fallback.
- `POST /api/admin/claim`, `GET /api/admin/overview`, `POST /api/admin/tracks/:id/status` — Server-enforced RBAC administration & audit logs.

## Admin Setup

1. Register or sign in to an AURIX account.
2. Open **Admin** in the sidebar.
3. On first run (when `ADMIN_PASSCODE` is unset), enter a strong passcode (6+ characters) to claim administrator privileges. Before sharing publicly, set `ADMIN_PASSCODE` in **Settings > Secrets**.

## Native Roadmap Notes

- The web Dynamic Island-style mini player is a browser Liquid Glass overlay; native iOS ActivityKit Live Activities (`AVAudioSession`, `MPNowPlayingInfoCenter`, `MPRemoteCommandCenter`) and Android Foreground MediaService require native wrapper targets.
