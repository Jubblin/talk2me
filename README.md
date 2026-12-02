# Talk2Me

Talk2Me is an augmentative and alternative communication (AAC) app. A user taps a picture, the device speaks it, and (in a later phase) their carers are alerted. One codebase targets iOS, Android (including low-end devices) and the web as a PWA.

This repository currently holds the **foundations**: the app shell, tooling, CI, and an offline-first local data model. MVP features (boards, speech, editor) come next.

## Stack

| Concern       | Choice                                   | Why                                                                                      |
| ------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| App framework | React Native + Expo SDK 58, TypeScript   | One codebase for iOS, Android and web; EAS handles store builds and over-the-air updates |
| Navigation    | Expo Router (`src/app/`)                 | File-based screens, deep links, works on web URLs                                        |
| Local data    | `expo-sqlite`                            | Real SQLite on device, wasm + OPFS on web; fast and small on low-end Android             |
| Tests         | Jest (`jest-expo`) + `sql.js`            | Data layer tests run against real SQLite in Node                                         |
| Lint / format | ESLint (`eslint-config-expo`) + Prettier |                                                                                          |
| CI            | GitHub Actions                           | Lint, format, type check, tests, web build on every PR                                   |

## Getting started

```bash
npm install
npm start        # then press i (iOS), a (Android) or w (web)
npm run check    # lint + format + typecheck + tests
```

Add native libraries with `npx expo install <pkg>` so versions match the SDK. See `AGENTS.md` for Expo conventions.

## Project layout

```
src/
  app/            Screens (Expo Router). _layout.tsx opens the database.
  data/           Domain models, Store (data access), StoreProvider (React context)
  db/             Db interface, schema + migrations, expo-sqlite adapter
  lib/            Small helpers (ids, clock)
__tests__/        Jest tests, with an in-memory sql.js Db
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

The dev server already sends these (see `metro.config.js`).
