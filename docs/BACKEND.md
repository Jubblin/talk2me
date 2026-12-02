# Backend: accounts, sync and carer alerts

Talk2Me uses [Supabase](https://supabase.com) as its backend, hosted in the **London region (AWS eu-west-2)**. The app still works fully offline: every device keeps its own SQLite copy and syncs when it can.

## Why Supabase (London)

| Need                                           | How Supabase covers it                                                                                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UK GDPR, data about vulnerable people          | Data stored in London. Supabase offers a DPA that covers transfers to its US parent company (check the current terms before signing). SOC 2 Type 2. Encrypted at rest and in transit. |
| One carer, many people; many carers per person | Plain Postgres tables with **row level security**: the database itself refuses rows you are not a carer for, whatever the app does. Tested in `supabase/tests`.                       |
| Sign-in                                        | Supabase Auth (email and password, email confirmation, short-lived tokens). MFA can be switched on later.                                                                             |
| Photos                                         | Private Storage bucket, one folder per person, same access rules.                                                                                                                     |
| Live alerts                                    | Realtime (in-app, respects row level security) plus an Edge Function that sends push alerts through Expo.                                                                             |
| No lock-in                                     | Open source and standard Postgres. The same migrations run on self-hosted Supabase on a UK host if that is ever required.                                                             |

**Cost.** The free plan is fine for development and pilots with test data. Before real users: the **Pro plan (about $25 a month)** for daily backups, no project pausing and the DPA, then sign the DPA in the dashboard. See risk R2 in [RISKS.md](RISKS.md).

## How it fits together

```
 Person's tablet (talking mode)                 Carer's phone (caring mode)
 ┌───────────────────────────┐                  ┌───────────────────────────┐
 │ press → speak (offline)   │                  │ dashboard, alert banner   │
 │ SQLite: boards, taps      │                  │ SQLite: copy of boards,   │
 │ SyncEngine ───────────────┼──► Supabase ◄────┼── taps for everyone they  │
 └───────────┬───────────────┘    (London)      │   care for                │
             │ new tap                │         └───────────▲───────────────┘
             └─► notify-carers ───────┴─► Expo push ─► APNs/FCM ──┘  (+ Realtime while open)
```

- **Accounts** are carers (or any adult who signs in). **People** are those who communicate; they do not need an account. `person_members` links them, as `admin` (can invite and remove carers) or `carer`.
- A person's own tablet is signed in with a carer's account and set to **Talking**. Carers' phones are set to **Caring**: they open on the dashboard and get alerts.
- **Invites**: an admin makes an 8-character code (Carer settings › Carers). The other carer signs in and enters it under Account. Codes work once, for 7 days.

### Sync rules (`src/sync/engine.ts`)

- Ids are UUIDs made on the device, so anything created offline merges cleanly.
- Edits: last writer wins, by the time of the edit on the device. The server skips an older write; that device then takes the newer copy on its next pull.
- Deletes are soft (`deleted_at`) so they reach every device.
- Each device pulls rows changed since its last cursor (with a 2-minute overlap for slow transactions). A carer newly linked to a person gets that person's full history (boards, symbols, last 30 days of taps).
- When a carer loses access, that person's data is removed from their devices on the next sync.
- Photos upload once to `symbol-images/<person>/<uuid>.jpg` and download once on other devices.
- Taps are sent straight after each press. Taps under 2 minutes old trigger push alerts; older ones (made offline) are history only.
- Sync runs at start, every minute, 10 seconds after local edits, when the app returns to the foreground, and when Realtime reports a change.

## Setting up the hosted project (one-off, needs your accounts)

1. **Create the project** at supabase.com: region **London (eu-west-2)**, a strong database password (keep it in a password manager).
2. **Auth settings** (Authentication › Providers › Email): keep "Confirm email" on, minimum password length 10. Set the Site URL to where the PWA is hosted.
3. **Apply the schema** from this repo:
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```
4. **Deploy the alert function**:
   ```bash
   npx supabase functions deploy notify-carers
   # optional, if Expo "enhanced push security" is on:
   npx supabase secrets set EXPO_ACCESS_TOKEN=<token from expo.dev>
   ```
5. **Point the app at it**: copy `.env.example` to `.env` and fill in the URL and publishable (anon) key from Project settings › API. For store builds, set the same two variables in the EAS environment.
6. **Push alerts on phones**: run `npx eas-cli@latest init` to create the EAS project (adds `extra.eas.projectId` to `app.json`), then `eas credentials` to add the Apple push key (APNs) and the Firebase (FCM) key. Push needs a development or store build; it does not work in Expo Go or simulators.
7. **Before real users**: upgrade to Pro, sign the DPA, and work through R2 in [RISKS.md](RISKS.md).

Never put the `service_role` key or database password in the app or in this repo. The Edge Function gets the service key from Supabase automatically.

## Local development and tests

- `npm test` runs the sync engine against an in-memory fake backend with the same rules (`__tests__/fakeRemote.ts`).
- `npm run test:db` applies every migration to a plain Postgres (with a small stand-in for Supabase's `auth` and `storage` schemas) and runs the access-rule tests in `supabase/tests`. Needs `psql` and a Postgres you can create databases on (set `PGHOST`, `PGUSER`, etc.). CI runs it against Postgres 15.
- With Docker, `npx supabase start` runs the full stack locally; point `.env` at the URL and anon key it prints.

## Why not a git repository?

Using a git repo as the data store was assessed and rejected for live user data (no per-person access control, no live alerts, permanent history conflicts with erasure). A public content repo for board templates is a possible later addition. See [ADR 0001](adr/0001-git-repo-as-backend-store.md).
