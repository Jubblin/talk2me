# Risk register

Risks that can stop or change a release. Review before each phase sign-off and before any store submission.

**Status**: Open, Mitigated or Closed. **Blocks**: the release that cannot ship while the risk is open.

| ID  | Risk                                  | Impact | Likelihood | Status | Blocks                         | Owner   | Raised     |
| --- | ------------------------------------- | ------ | ---------- | ------ | ------------------------------ | ------- | ---------- |
| R1  | ARASAAC pictograms are non-commercial | High   | High       | Open   | Any paid or commercial release | Jubblin | 2026-12-02 |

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
