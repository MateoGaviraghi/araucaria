# 07 — Infrastructure

> Where phase 1 runs, its environment variables, how it deploys, how media is prepared, how data is backed up, and who owns which account.

## Environments

Since 2026-12-11 the site runs on Cloudflare Workers (`D-058`). Until then it ran on Vercel Hobby (`D-005`); Vercel disabled the project that day.

| Environment | Where | Database |
|---|---|---|
| Local (Next) | `npm run dev` | The Neon `dev` branch, never production |
| Local (Worker) | `npm run cf:preview` — the built Worker under wrangler, port 8787 by default (`araucaria-cf-local` in `.claude/launch.json` uses 8791) | Same `dev` branch (it reads `.env.local`) |
| Production | Worker `araucaria-multiespacio` → `araucaria-multiespacio.nodotech-dev.workers.dev` and, once the DNS zone is in Cloudflare, `araucariamultiespacio.com.ar` | Neon `production` branch (`D-016`) |

There is no preview environment per branch. A change is tried on the local Worker against `dev` before it is published.

## Hosting

- **Cloudflare Workers**, account `nodotech.dev`, through `@opennextjs/cloudflare` (`wrangler.jsonc`, `open-next.config.ts`).
- **Bindings:** `ASSETS` (everything under `public/` and `/_next/static`), R2 bucket `araucaria-cache` (`NEXT_INC_CACHE_R2_BUCKET`, the cached entries), D1 database `araucaria-tags` (`NEXT_TAG_CACHE_D1`, the tag revalidation times behind `updateTag`), and the Worker's reference to itself.
- **Runtime:** workerd with `nodejs_compat`. Node only builds (`.nvmrc` 24.22.3).
- **Known limits (`G-073`):** the adapter does not fully support Cache Components yet, and `proxy.ts` support is experimental. Both were tested on the local Worker on 2026-12-11.
- **Region:** the Worker runs at the Cloudflare location nearest the visitor; Neon stays in `aws-sa-east-1` (São Paulo).
- **Domain:** a Worker takes a custom domain only when the domain's DNS zone is in Cloudflare. The nameservers are changed at DonWeb by Mateo; the records that existed there are copied to the Cloudflare zone first.

## Environment variables

**Names only. No `.env.example`, ever.**

| Name | Scope | Where the value lives |
|---|---|---|
| `DATABASE_URL` | Server | Worker secret (`npx wrangler secret put DATABASE_URL`), the Neon `production` connection string. Locally `.env.local` holds the `dev` one, also read by `drizzle.config.ts` |
| `IP_HASH_SALT` | Server | Worker secret. Random 32 bytes for `HMAC-SHA256` of client IPs; a different value from local. Rotating it only resets rate-limit history |
| `NEXT_PUBLIC_WHATSAPP_NUMBER` | Public | Digits only, e.g. `5493424079376`. Inlined at **build**: it is read from `.env.production.local` on the machine that runs `cf:deploy` (git-ignored). That file also holds the production `DATABASE_URL`, because the build prerenders the cached reads and they must come from production, not from `dev`. Changing the number means editing that file and deploying again. Not a secret |

**As deployed on 2026-12-11 (`G-075`, `TD-011`):** no Worker secret is set. The adapter copies the `.env*` values into the Worker bundle, so production reads `DATABASE_URL` from `.env.production.local` and `IP_HASH_SALT` from `.env.local` of the deploying machine. Moving both to `wrangler secret put` is `TD-011`. Values never go through a chat, `wrangler.jsonc` or `vars`.

## Deploy

- By hand, from `main`, on Mateo's word: `npm run typecheck`, `npm run lint`, then `npm run cf:deploy` (it runs `next build`, bundles the Worker, fills the R2 cache and publishes).
- No GitHub Action and no deploy on push.
- **Going back:** `npx wrangler rollback` returns to the previous Worker version (code only; secrets and the database do not go back).
- `R2` changes (auth, actions, headers, rate limits, env) are tried on the local Worker (`npm run cf:preview`) against `dev` before publishing (`09-RULES.md` §6).
- After any deploy that changes Server Actions, open the panel once and cross out / restore a test module on a date far in the future.

## Security headers

Set in `next.config.ts` `headers()` for all routes:

| Header | Value |
|---|---|
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` | `DENY` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |
| `Content-Security-Policy` | Written in WU-09 against the real asset list (self, Vercel, `wa.me` navigation); verified in the browser console |

Additionally, on `/admin/*`: `X-Robots-Tag: noindex, nofollow` and `Cache-Control: no-store`.

## Media pipeline

Temporary sources: `C:\Users\mateo\Downloads\contenido-araucaria\`. Output goes to `public/media/` (phase 1). Phase 1 total budget for committed media: **≤ 25 MB**.

**`scripts/build-media.sh` is the pipeline.** It wipes and rebuilds `public/media/` from the sources; when the originals arrive (`CR-01`, `CR-02`), point `SRC` at them and run it again. Requires `ffmpeg` and `ffprobe` on `PATH` (built with 8.1).

| Output | Source | Values (measured in WU-06, `D-022`) |
|---|---|---|
| `hero.mp4` — 720×1280, 10 s, **1.93 MB** | `IMG_9789.MOV`, 7–17 s | `-an -c:v libx264 -preset slow -crf 30 -pix_fmt yuv420p -vf "scale=720:-2,fps=30" -movflags +faststart` |
| `hero-poster.jpg` 1080×1920 **155 KB**, `hero-poster.avif` **50 KB** | the clip's own first frame (7 s) | `-frames:v 1 -q:v 4`; AVIF with `libaom-av1 -crf 34 -still-picture 1` |
| `galeria/*.mp4` (since 2026-10-13, `D-054`) — 3 WhatsApp tiles 480×848 (patio, quincho, pileta, plus `fachada`) and 7 of the client's 4K clips at **720×1280**, CRF 28, 2.4–8 s (`salon-recorrido`, `salon-ventanales`, `salon-aparador`, `patio-galeria`, `patio-pergola`, `patio-cesped`, `cocina`), each with a `.jpg` poster; before that: 6 tiles 480×848, 2–8 s, **2.85 MB** together, plus a `.jpg` poster each | 5 of the 6 WhatsApp videos | Same as the hero with `scale=480:-2` and `-crf 28` |
| `fotos/*.jpg` (since 2026-10-13) — 3 walkthrough stills (`jardin`, `quincho`, `pileta`), 1 Instagram crop (`pileta-cascada`) and 4 of the client's HEIC photos cut to 9:16 at 1080×1920 (`salon-ventanales`, `salon-desde-galeria`, `salon-fondo`, `bano`; HEIC goes through a PNG step because its tile graph rejects `-vf`); before that: 5 stills 1080×1920 and 2 crops ~450 px, **1.19 MB** | the walkthrough; one Instagram carousel screenshot | `-frames:v 1 -q:v 4`; crops with `crop=w:h:x:y`, never upscaled |
| `logo-sum.png` — 256×256, transparent, ~33 KB (`D-055`) | `assets/marca/logo-sum-emblema.png` (486 px, the SUM's brown emblem cut out of the client's logo on light blue; the waves are holes) | `scale=256:256:flags=lanczos`. Before: `logo-araucaria.png` from the multiespacio master (`D-052`), and before that a 404 px Instagram crop |

**Brand files outside the pipeline (`D-052`):** `assets/marca/` holds the two logo masters Mateo recreated on 2026-10-09 (`logo-araucaria-transparente.png`, the emblem on alpha; `logo-araucaria-azul.png`, 1254 px on its navy). From them, by hand: `app/icon.png` (192, the tab), `app/apple-icon.png` (180, home screen, navy version) and `app/opengraph-image.png` (1200×630, navy version centred on its navy, the WhatsApp/Instagram link preview), with `app/opengraph-image.alt.txt`. Next.js turns these files into the `<link rel="icon">` and `og:image` tags; `metadataBase` in `app/layout.tsx` is `https://araucariamultiespacio.com.ar`. **Since 2026-10-13 (`D-055`) the site is the SUM's:** `assets/marca/logo-sum-celeste.png` and `logo-sum-blanco.png` (the client's two versions, 1080×1350) and `logo-sum-emblema.png` (the cut-out); `app/icon.png` is the emblem, `app/apple-icon.png` and `app/opengraph-image.png` the full logo on its light blue `rgb(181,201,208)`. The multiespacio masters stay for when the other spaces open.

Measured 2026-09-17: **6.64 MB of the 25 MB budget**, 23 files. Measured 2026-10-13 (`D-054`): **12.57 MB**, 36 files. The client's material is read from `$SRC/nuevas-fotos` (`NUE` overrides it).

Rules that hold whatever the source is: every published video is H.264 / `yuv420p` and silent, because HEVC does not play in every browser (`G-001`); every output carries `-map_metadata -1`, because the iPhone sources embed GPS coordinates; the hero poster is the clip's own first frame, so playback does not jump; nothing is upscaled. The previous reference command (1080 at CRF 26) was measured at **14.6 MB per 8 s** — 78 MB for the hero alone — and replaced (`D-022`). If a future source blows the budget, video moves to object storage (decided then, recorded in `10-MEMORY.md`).

## Backups and restore

- **Neon Free** (verified 2026-09-16 in neon.com/docs/introduction/plans): history window for instant restore **6 hours**, capped at 1 GB of history; **1** manual snapshot; no scheduled backups; 10 branches per project. A mistake noticed more than 6 hours later cannot be undone with instant restore: the tested `pg_dump` below is the real backup.
- **Before launch:** take one `pg_dump` of production and **restore it into a scratch Neon branch**, then compare row counts. An untested backup does not count.
- Restoring availability is low-stakes (the owner can re-cross modules). Restoring the credential is not: after any restore, rotate the password (`08-SECURITY.md` §6).

## Accounts and ownership

| Account | Owner in phase 1 | Holds |
|---|---|---|
| GitHub `MateoGaviraghi/araucaria` | Nodo (Mateo) | Code, docs |
| Cloudflare (`nodotech.dev`) | Nodo (Mateo) | Hosting, secrets, DNS zone once moved (`D-058`) |
| DonWeb | Nodo (Mateo) | Domain registration (and DNS until the zone moves) |
| Neon | Nodo (Mateo) | Database |
| Instagram, WhatsApp numbers, email | Client | Content and contact |

Phase 1 runs on Nodo's accounts. Moving hosting and database to client-owned accounts is part of phase 2, with the domain (`OQ-03`). Every access above is revocable in one step by its owner.

## Observability

- Worker logs (`observability` on in `wrangler.jsonc`; `npx wrangler tail` live) for debugging.
- `admin_audit` in Neon for every privileged action (12 months).
- No error tracker in phase 1 (`OQ-04`).

## Cost

| Item | Monthly |
|---|---|
| Cloudflare Workers, R2, D1 | $0 on the free plan; the account's plan was not confirmed (2026-12-11) |
| Neon Free | $0 |
| WhatsApp (`wa.me` links) | $0 |
| **Total** | **$0** |
