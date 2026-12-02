# ADR 0001: Git repository as a backend data store

- **Status:** Proposed
- **Date:** 2026-12-02
- **Deciders:** Jubblin
- **Related:** [BACKEND.md](../BACKEND.md), [RISKS.md](../RISKS.md) (R1, R2)

## Context

Talk2Me already syncs through Supabase in London (Postgres with row level security, Auth, Storage, Realtime and an Edge Function for push alerts), with an offline-first SQLite copy on each device. The question is whether a separate git repository (for example a private GitHub repo) could hold the backend data instead of Supabase, or alongside it.

The requirements any live data store has to meet:

1. Many people and many carers, on many devices, kept in step.
2. One carer looks after many people; a person can have many carers; carers can be removed.
3. A press is spoken on the device **and** reaches carers within seconds.
4. Every press is captured for analytics.
5. Offline first: edits made offline merge when back online.
6. Access control per person and per carer.
7. UK GDPR: special category data about children and adults who may lack capacity, including the right to erasure and a retention limit.
8. Runs on low-end Android and as a PWA in any browser, without the people or carers needing technical accounts.
9. Photos of real people and places.

## Options considered

### A. Git repo replaces Supabase for live data

Each device would read and write JSON files in a repo through the GitHub REST API (`/contents`, or the Git Data API for multi-file commits), or clone it with a JS git client (isomorphic-git) in the app.

| Requirement             | How a git repo fares                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access control (2, 6)   | **Fails.** GitHub permissions are per repository, not per file or row. Anyone who can read the repo reads every person's data. Separating people would need one repo per person and an org-level permission system rebuilt by hand.                                                                                                                                                                      |
| Auth (8)                | **Fails.** Writing needs a GitHub token on each device. Either every carer needs a GitHub account and an OAuth flow, which is unrealistic for care staff and families, or the app ships a shared token, which anyone can extract from the app bundle or PWA and use to read or wipe everyone's data. Hiding the token behind a server means building a backend anyway.                                   |
| Live alerts (3)         | **Fails.** Git has no push channel. Carers would poll. Webhooks fire on push but go to a server, not to phones, so a server is still needed to send APNs/FCM alerts.                                                                                                                                                                                                                                     |
| Every press logged (4)  | **Poor.** One commit per press, from every device, is a write-heavy workload. Each `/contents` write needs the current file SHA, so concurrent devices writing the same file get 409 conflicts and must retry. GitHub's secondary limits cap content-creating requests (roughly 80 a minute and 500 an hour per account at the time of writing), and a busy carer team on a shared token would hit them. |
| Rate limits (1, 8)      | **Poor.** 5,000 REST requests an hour per authenticated user, 60 for anonymous. With a per-minute sync on many devices sharing one token, the budget runs out; with per-user tokens we are back to everyone needing an account.                                                                                                                                                                          |
| Offline merge (5)       | **Mixed.** Git is good at merging text, but our conflicts are per row (last writer wins on a symbol). Git would report file-level conflicts that the app has to resolve itself, which is the same work the current sync engine already does, plus a git client on the device.                                                                                                                            |
| Latency                 | **Poor.** A REST write is a few hundred milliseconds to a second or more; a multi-file commit through the Git Data API is 4 to 5 calls. Pulling changes means listing commits and fetching trees, not "rows changed since X".                                                                                                                                                                            |
| GDPR (7)                | **Fails.** Git keeps every version forever by design. Erasure or a 13-month retention limit means rewriting history and force-pushing, and copies survive in every clone, fork, cached PR view and backup. GitHub stores repos in the US; residency elsewhere is only offered on GitHub Enterprise Cloud, at enterprise pricing and in a limited set of regions. A DPIA would struggle to justify this.  |
| Photos (9)              | **Poor.** Binary files bloat history permanently (deleted photos still sit in history). Files over 100 MB are refused and repos are expected to stay under a few GB. Git LFS adds a separate quota and its own auth.                                                                                                                                                                                     |
| Low-end Android and PWA | **Poor.** Cloning with isomorphic-git means holding packfiles in memory and on storage, which is heavy on low-end phones. In a browser, the GitHub API's CORS rules allow API calls but not git's smart HTTP clone, so the PWA would need a proxy.                                                                                                                                                       |
| Analytics               | **Poor.** Querying "most used words this week across everyone I care for" means downloading and parsing files. Postgres answers it with one query.                                                                                                                                                                                                                                                       |

Conclusion: a git repo cannot meet the access control, auth, live alert or GDPR requirements without a server in front of it, and once that server exists it is doing the job Supabase already does, worse.

### B. Git repo alongside Supabase for live data (dual write)

Same problems as A for whatever goes into git, plus two sources of truth to keep consistent. No benefit over Supabase's own backups.

### C. Git repo for shared, non-personal content (recommended partial role)

Git is a good fit for content that is **public or shared, changes rarely, benefits from review and version history, and contains nothing about a real person**:

- **Starter board templates.** Today the first-run vocabulary is hard-coded in `src/data/seed.ts`. As versioned JSON in a content repo, speech and language therapists or other contributors could propose new packs (for example "School", "Hospital visit", "Bedtime") through pull requests, with review before they reach anyone.
- **Symbol pack manifests.** Which symbols a pack uses, with label, speech text and colour. Only symbols whose licence allows redistribution may be included as images; ARASAAC references should stay as ids so the licence position (R1) does not get worse. This also gives a clean place to swap in a commercially licensed set if R1 is resolved that way.
- **Translations** of the starter vocabulary and UI copy.
- **Remote config** that is safe to be public, such as feature flags or a minimum supported app version.

The app would **read** this content anonymously from a static host (GitHub Pages, or a CDN that serves tagged releases), never write it, and keep a copy bundled in the app so first run works offline. Reads of a static file do not count against the GitHub API limits and need no token.

### D. Git repo for backups or analytics exports (not recommended)

A scheduled export of user data or analytics to git would copy special category data to the US with permanent history, which is exactly what R2 has to avoid. Supabase Pro's daily backups (and point-in-time recovery if needed) already cover backup. If analytics exports are wanted later, anonymised aggregates into a UK-hosted store are the right shape, not git.

## Decision

1. **Keep Supabase (London) as the only store for live user data**: people, boards, symbols, photos, presses, carer links and alerts. Do not store any personal data in a git repository, including backups and exports.
2. **Optionally, use a separate public git repository for shared, non-personal content** (board templates, symbol pack manifests, translations, safe config), read-only from the app, published as static files, with a bundled fallback.

## Consequences

**Good**

- Access control, live alerts, erasure and UK hosting stay where they are already built and tested (`supabase/tests`).
- Content packs get review, history and contributions from people outside the codebase, without an app release for each new pack.
- Nothing in the content repo needs to be secret, so a leaked URL or forked repo is harmless.

**Costs and risks**

- A second repository to maintain, with a JSON schema and validation in its CI.
- The app must treat downloaded packs as untrusted input: validate against the schema, cap sizes, and allow only `https` links in `open_url` tiles.
- Contributors could add symbols with incompatible licences. The content repo needs a `LICENSES` record per pack and a CI check that every image has a licence that allows our intended use.

## First small step (if option C is approved)

Keep it to one pull request in this repo and a new, empty content repo:

1. **Define the pack format** in `src/data/packs.ts`: a `BoardPack` type (`id`, `version`, `locale`, `licence`, `boards[]` with `name`, `columns`, and `tiles[]` of label, speech text, colour, optional `arasaacId`, optional `navigate` to another board in the pack) and a validator.
2. **Move today's starter vocabulary** out of `seed.ts` into `assets/packs/starter.en-GB.json` in that format, and make `ensureStarterContent` build boards from the pack. Behaviour is unchanged; existing tests cover it.
3. **Create `talk2me-content`** (public) with that same JSON, a schema check in CI, and GitHub Pages publishing from tagged releases.
4. **Later, separately approved:** a "Add a board pack" screen in Carer settings that fetches the published index, previews a pack, and imports it into the current person's boards. Imported boards then sync through Supabase like any others.

Steps 1 and 2 are useful on their own (cleaner seed data, ready for translations) even if the content repo never happens.
