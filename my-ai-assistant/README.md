# ACE — Apex Coding Environment

A Next.js (App Router) chat workspace for a Gemini-backed coding assistant, with Supabase auth/persistence and a Capacitor shell for Android and iOS.

## Architecture

| Piece | Where |
| --- | --- |
| Chat UI | `components/chat-interface.tsx` |
| Markdown / code rendering | `components/markdown-renderer.tsx` |
| Streaming chat endpoint | `app/api/chat/route.ts` |
| Conversation title endpoint | `app/api/generate-title/route.ts` |
| Assistant system prompt | `config/ai-config.ts` |
| Supabase client | `lib/supabase.ts` |
| Database schema + RLS policies | `supabase/migrations/` |

The model is only ever called from the route handlers, so `GOOGLE_GENERATIVE_AI_API_KEY` stays server-side. Both routes validate their payloads and apply a per-IP, per-process rate limit (`lib/rate-limit.ts`); the endpoints are otherwise unauthenticated, so swap in a shared store and/or a Supabase JWT check before exposing them widely.

**Route handlers cannot exist in a static export.** The web build therefore runs in server mode (`npm run build`), and the mobile bundle opts into the export (`npm run build:mobile`) and calls the deployed web origin through `NEXT_PUBLIC_API_BASE_URL`.

## Getting started

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase anon key (public; RLS protects the data) |
| `GOOGLE_GENERATIVE_AI_API_KEY` | yes (server) | Gemini key used by `/api/*` |
| `GOOGLE_MODEL_ID` | no | Model override, defaults to `gemini-2.5-flash` |
| `NEXT_PUBLIC_API_BASE_URL` | mobile only | Origin the client calls for `/api/*`; empty for web |

Signed-out visitors get an in-memory guest session, so the app runs without Supabase data — but the client still needs the two `NEXT_PUBLIC_SUPABASE_*` values to boot.

### Database

Apply `supabase/migrations/0001_chat_schema.sql` to your project (Supabase SQL editor, or `supabase db push`). It creates `chat_sessions` / `chat_messages`, the cascade delete, and the RLS policies the client relies on.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Production web build (server mode, API routes included) |
| `npm run build:mobile` | Static export into `out/` for Capacitor |
| `npm run start` | Serve the production web build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |

## Mobile (Capacitor)

```bash
NEXT_PUBLIC_API_BASE_URL=https://your-deployment.example.com npm run build:mobile
npx cap sync
npx cap open android   # or: npx cap open ios
```

The native shell has no server of its own, so `NEXT_PUBLIC_API_BASE_URL` must point at a deployment that serves the route handlers. Leaving it empty ships an app whose `/api/chat` requests resolve against `https://localhost` and fail.

## Deployment

The root `netlify.toml` (Netlify only reads the root one) sets `base = "my-ai-assistant"` and builds in server mode with `@netlify/plugin-nextjs`. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `GOOGLE_GENERATIVE_AI_API_KEY` in the site's environment or the build fails.
