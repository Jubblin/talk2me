# Talk2Me

Talk2Me is an augmentative and alternative communication (AAC) app. A user taps a picture, the device speaks it, and (in a later phase) their carers are alerted. One codebase targets iOS, Android (including low-end devices) and the web as a PWA.

The current release is **MVP+1**: tap-to-speak boards and a carer editor that work fully offline, plus optional carer accounts that sync boards, pictures and every press across devices, a live carer dashboard, and alerts on carers' phones. See [docs/BACKEND.md](docs/BACKEND.md).

## What it does

**For the person communicating**

- A grid of picture buttons. Tapping one speaks it out loud straight away (device text-to-speech, works offline).
- Buttons can also open another board (folders, shown with a ▸ and a purple border) or a third-party app or website (shown with ↗). Links open in a new tab on the web so the board stays open.
- Home and Back buttons, and a bar showing the last thing said. Tap the bar to say it again.
- Repeat taps within a set time are ignored, which helps with tremor.
- A starter vocabulary on first run (Home, Food and drink, Feelings), with ARASAAC pictures fetched in the background when online.

**For carers** (press and hold ⚙ for 1.5 seconds, so it is not opened by accident)

- Several people can use one device; switch who is using it, or add someone.
- Create, rename, delete boards; choose pictures per row and the home board.
- Add and edit pictures: take a photo, choose one from the library, or search the ARASAAC symbol library. Set the word, what it says, colour (Fitzgerald key), and what pressing it does. Reorder with ↑ ↓.
- Speech speed and voice, words under pictures on/off, tap delay.
- Activity: most-used words and the latest presses. Every press is logged with who, what, when and which device.
- **Account and sync**: sign in to keep a person's boards, pictures and activity in step across their tablet and carers' phones. Works offline and catches up when back online.
- **Carers**: one carer can look after many people, and a person can have many carers. Admins invite carers with a one-time code and can remove them.
- **This device is for**: _Talking_ (a person's own device) or _Caring_ (opens on the dashboard, shows each press live, and push alerts on iOS and Android).

**Dashboard** (caring devices): everyone you look after, what they said last, how much today and their most used words, updating live.

**Images**: photos are shrunk to 512 px and copied into the app's own storage (stored as relative `local:` refs because the iOS document path can change between updates). On the web they are stored as small JPEG data URIs. ARASAAC pictograms are downloaded once on iOS and Android so boards work offline.

> **ARASAAC licence:** pictograms are CC BY-NC-SA (non-commercial). Attribution is shown in Carer settings. This blocks any paid or commercial release until it is cleared: see risk R1 in [docs/RISKS.md](docs/RISKS.md).

## Screens and flows

Every screen, with screenshots and user-flow diagrams, is in [docs/SPEC.md](docs/SPEC.md).

## Stack

| Concern       | Choice                                                               | Why                                                                                      |
| ------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| App framework | React Native + Expo SDK 58, TypeScript                               | One codebase for iOS, Android and web; EAS handles store builds and over-the-air updates |
| Navigation    | Expo Router (`src/app/`)                                             | File-based screens, deep links, works on web URLs                                        |
| Local data    | `expo-sqlite`                                                        | Real SQLite on device, wasm + OPFS on web; fast and small on low-end Android             |
| Tests         | Jest (`jest-expo`) + `sql.js`                                        | Data layer tests run against real SQLite in Node                                         |
| Lint / format | ESLint (`eslint-config-expo`) + Prettier                             |                                                                                          |
| Backend       | Supabase (London): Postgres, Auth, Storage, Realtime, Edge Functions | UK hosting, row level security for carer access, open source; see `docs/BACKEND.md`      |
| Push alerts   | `expo-notifications` + Expo push service                             | One API for APNs and FCM                                                                 |
| CI            | GitHub Actions                                                       | Lint, format, type check, tests, web build, database access-rule tests on every PR       |

## Getting started

```bash
npm install
npm start        # then press i (iOS), a (Android) or w (web)
npm run check    # lint + format + typecheck + tests
npm run test:db  # backend migrations + access rules on a local Postgres
```

Without a `.env` the app runs on one device with no backend, as before. To connect a backend, copy `.env.example` to `.env` (see `docs/BACKEND.md`).

Add native libraries with `npx expo install <pkg>` so versions match the SDK. See `AGENTS.md` for Expo conventions.

## Project layout

```
src/
  app/            Screens (Expo Router). _layout.tsx opens the database.
    board/[id]    The communicator's board
    carer/        Carer settings, board editor, picture editor, activity
  components/     Symbol tile and image, ARASAAC picker, form controls
  data/           Models, Store, seed content, settings, press handling, React providers
  db/             Db interface, schema + migrations, expo-sqlite adapter
  lib/            Speech, images (.web.ts for the PWA), ARASAAC, links, theme
  sync/           Sync engine, Supabase client, push alerts, SyncProvider
supabase/
  migrations/     Backend schema and row level security
  functions/      notify-carers Edge Function (push alerts)
  tests/          Access-rule tests on plain Postgres
__tests__/        Jest tests, with an in-memory sql.js Db and a fake backend
docs/             Spec with screenshots and flows (SPEC.md), backend (BACKEND.md), risk register (RISKS.md), Cloudflare hosting assessment (HOSTING-CLOUDFLARE.md)
scripts/screenshots/  Captures docs/screens from the web build
```

## Data model (offline-first)

Everything is stored on the device first, so the app works with no signal. Tables:

- **users**: a communicator or a carer on this device, with an optional home board.
- **boards**: a grid of symbols owned by a user (`columns` sets the grid width).
- **symbols**: one tile: label, optional speech text, image (none, ARASAAC pictogram, camera or library photo) and an action: `speak`, `navigate` to another board, or `open_url` for third-party tools.
- **tap_events**: append-only log of every press (who, what was spoken, when, which device) for carer alerts and analytics.

Built for later sync with a backend:

- Ids are client-generated UUIDs, so records created offline never clash.
- Editable rows carry `updated_at`, `deleted_at` (soft delete, so deletions sync), `dirty` and `server_version`. `Store.dirtyRows()` and `Store.markSynced()` are the push hooks; `markSynced` leaves a row dirty if it changed again mid-push.
- Tap events are pushed in batches with `Store.unsyncedTaps()` / `markTapsSynced()`.
- Schema changes are append-only migrations in `src/db/schema.ts`, tracked with `PRAGMA user_version`.

## Web / PWA hosting

`expo-sqlite` on web needs cross-origin isolation. Any host serving `npm run build:web` output (`dist/`) must send:

```
Cross-Origin-Embedder-Policy: credentialless
Cross-Origin-Opener-Policy: same-origin
```

The dev server already sends these (see `metro.config.js`). Hosts that cannot set headers, such as GitHub Pages, are covered by `public/coi-sw.js`: a small service worker that adds the two headers to the app's own responses. On the first visit the page registers it and reloads once. It caches nothing. The worker sends the same `credentialless` policy as other hosts, so browsers that do not support it (check Safari before relying on the PWA there) behave the same as on any host.

`npm run build:web` runs `expo export` and then `scripts/web-pwa.js`, which adds the web app manifest and icons (`public/icons/`), links the service worker, and copies `index.html` to `404.html` so refreshing or opening a deep link such as `/carer/dashboard` loads the app on static hosts.

To serve the app from a subpath, set `EXPO_BASE_URL` when building (it sets Expo's `experiments.baseUrl` through `app.config.js`):

```bash
EXPO_BASE_URL=/talk2me npm run build:web
```

### GitHub Pages

`.github/workflows/pages.yml` builds and deploys the PWA on every push to `main` (every merged PR), and can be run by hand from the Actions tab. The site is at `https://jubblin.github.io/talk2me/`, or at the root of a custom domain if one is set (the base path comes from the Pages settings automatically).

One-off setup, done by a repo admin in GitHub:

1. **Settings › Pages › Build and deployment › Source: GitHub Actions.**
2. The repo is private. Pages for private repos needs a paid plan (GitHub Pro, Team or Enterprise). **The published site is public** even though the code is not.

The Pages build is given no Supabase settings, so the site runs with no backend: everything stays in the visitor's browser, as in the MVP. Do not add `EXPO_PUBLIC_SUPABASE_*` to this workflow, or invite real people to use the public site, until R2 in `docs/RISKS.md` is cleared.
