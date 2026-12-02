# Risk register

Risks that can stop or change a release. Review before each phase sign-off and before any store submission.

**Status**: Open, Mitigated or Closed. **Blocks**: the release that cannot ship while the risk is open.

| ID  | Risk                                                                             | Impact | Likelihood | Status | Blocks                            | Owner   | Raised     |
| --- | -------------------------------------------------------------------------------- | ------ | ---------- | ------ | --------------------------------- | ------- | ---------- |
| R1  | ARASAAC pictograms are non-commercial                                            | High   | High       | Open   | Any paid or commercial release    | Jubblin | 2026-12-02 |
| R2  | Data protection sign-off not done (DPIA, DPA, privacy notice)                    | High   | High       | Open   | Any release with real users' data | Jubblin | 2026-12-02 |
| R3  | Push alerts carry what a person said through third parties and onto lock screens | Medium | Medium     | Open   | Store release (decide default)    | Jubblin | 2026-12-02 |
| R4  | PWA carers get no alerts while the browser tab is closed                         | Medium | High       | Open   | None (known limitation)           | Jubblin | 2026-12-02 |
| R5  | Edit conflicts use device clocks                                                 | Low    | Low        | Open   | None                              | Jubblin | 2026-12-02 |

## R1: ARASAAC pictograms are licensed for non-commercial use only

**Risk.** Talk2Me uses ARASAAC pictograms for the starter boards and the symbol search. ARASAAC publishes them under CC BY-NC-SA 4.0, which does not allow commercial use. A paid App Store app, in-app purchases, a subscription, or selling the app to care providers could all count as commercial use.

**Impact.** Shipping a paid build that includes ARASAAC symbols could breach the licence. That could mean a takedown from the stores, a requirement to remove the symbols from users' boards, or legal costs. ShareAlike may also apply to derived symbol sets.

**Blocks.** Any paid or commercial release. This includes paid downloads, in-app purchases, subscriptions and B2B licensing. Free, non-commercial builds (testing, pilots, a free app) can ship with attribution, which is already shown in Carer settings.

**Ways to clear it (pick one):**

1. Get written permission from ARASAAC (Government of Aragón) for commercial use.
2. Replace or supplement ARASAAC with a commercially licensed symbol set, such as a licensed proprietary set or an open set whose licence allows commercial use. Keep the image-source abstraction (`imageSource`, `src/lib/arasaac.ts`) so a set can be swapped.
3. Ship ARASAAC only in a free tier and gate the paid tier to photos and commercial symbols. This needs legal advice before relying on it.

**Already in place.** Photos taken with the camera or picked from the library carry no third-party licence. The app works without ARASAAC (word-only tiles and photos). ARASAAC attribution is shown in Carer settings and the picker.

**Before any paid release.** Record the chosen option, the evidence (permission letter or licence), and set Status to Closed.

## R2: Data protection sign-off is not done

**Risk.** Talk2Me now stores, on a server, what people with communication needs say and when. Some of these people are children or adults who may lack capacity, and what they say can reveal health information (special category data under UK GDPR). Processing like this needs a Data Protection Impact Assessment (DPIA) before it starts.

**Blocks.** Any release where real people's data reaches the backend, including pilots. Development and testing with made-up data can continue.

**To clear it:**

1. Write the DPIA (ICO template): purposes, lawful basis (likely legitimate interests or the care provider's public task, plus an Article 9 condition such as health or social care), who the controller is (Talk2Me's operator, or each care provider with Talk2Me as processor).
2. Upgrade Supabase to Pro and sign its DPA; record the international transfer terms for its US parent. Data stays in London (eu-west-2).
3. Privacy notice in plain and easy-read English; consent or best-interests process for people who cannot consent themselves.
4. Retention: decide how long tap history is kept (proposal: 13 months, then delete or anonymise) and add a scheduled deletion job.
5. Subject access and deletion: a way to export and delete a person's data on request.
6. Register with the ICO (data protection fee) if not already.

**Public web build.** The PWA is published to GitHub Pages from `main` (see README, "GitHub Pages"). It is a public site, built with no backend, so anything typed into it stays in that browser. Until R2 is cleared, it is for demos and testing with made-up data only: do not connect it to Supabase or ask real people (or their carers) to use it.

**Already in place.** UK hosting, row level security tested in CI, private photo storage, no hard deletes from the app, carers lose access (and local copies) when removed, short-lived sign-in tokens, sign-out wipes the device.

## R3: Push alerts carry what was said through third parties

**Risk.** A push alert's text passes through Expo's push service (US) and Apple or Google, and can show on a carer's lock screen where others can see it.

**Mitigation in place.** Each carer can turn off "Show the words in the alert" per person (alert then says only that a picture was pressed). Alerts carry the person's display name and the words only.

**Decide before store release.** Whether words should be off by default, and record the choice in the DPIA. Option: send a content-free push and let the app fetch the words after unlocking.

## R4: PWA carers get no alerts while the tab is closed

**Risk.** Carers using the web app see live alerts only while it is open. Native apps get push alerts.

**Way to clear it.** Add Web Push (service worker plus VAPID keys) and send to web subscriptions from `notify-carers`. Planned as a follow-up.

## R5: Edit conflicts use device clocks

**Risk.** When two carers edit the same picture offline, the later edit by device clock wins. A device with a badly wrong clock could win or lose wrongly. Taps are never affected (append-only).

**Mitigation.** Most devices set time automatically; conflicts on the same picture are rare. Could move to server-assigned ordering later if it causes problems.
