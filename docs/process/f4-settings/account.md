# Account on a fresh development installation

**PASS for reading Account.** The full [personal settings capability](../ledger.md#phase-4)
remains PARTIAL. Saving a preferred name and managing private preferences were outside this run.

Tested `c5c65e43b4d00566aa02ccfbbfccb2e7758043e3` on 15 December 2026 UTC.
Installation started at 02:01:55. The browser finished at 02:06:42.
Health checks and release of the secondary slot completed at 02:07:39.
Installation, browser, health check and shutdown each returned zero.

## How to repeat the journey

1. Claim a free secondary development slot. Set the public organisation name and use
   the development provider with no paid model. Start with `infra/dev-stack/up.sh --fresh`
   and the claimed slot id. This run used the secondary installation with the automatic
   full journey disabled so that only the Account checks ran.
2. Use the existing development sign-in journey with two separate Zitadel test accounts.
   Admit an admin and a member. Wait for saved membership and OpenFGA permissions.
   Add the member to a new local group through the admin's group commands and wait for
   both the group list and permissions to reflect the change.
3. Open Account in separate browser contexts. Compare the visible name and email with
   each checked sign-in. Check the member at 390 and 1280 pixels and the admin at 390.
4. Use Enter to open My tools and the welcome survey from the member's Account. Remove
   the group membership through the admin account, then reload Account on the phone.
5. Check the response to an admin request with a different target member, then to a
   request without a session. Clear the desktop member's cookies and reload.
   Check the health of the installation and release the claimed slot.

## Observed results

| Expected | Observed |
| --- | --- |
| Keep each sign-in separate | PASS. Both roles, names and the verified email rule matched. The reply used `Cache-Control: no-store`. |
| Show the configured organisation and current groups | PASS. Only the member saw the test group. It disappeared on reload after removal. |
| Show the assignment and open the next steps | PASS. Both widths showed an assigned assistant and received a live monthly budget. The keyboard opened My tools and the survey. |
| Refuse another target or a missing session | PASS. Targeting was refused and an anonymous read returned 401. The expired session showed no identity, budget or ChatGPT card. |

No real model provider or personal subscription was used. Assignment alone does not
establish chat readiness. A member without an assistant, an unavailable service,
keyboard retry and reduced motion were checked separately with disposable browser
replies using `nice -n 10 npm run visual:f4-settings` after the production web build.
Those checks produced 22 captures and do not count as live proof of those states.
Separate automated tests covered a change of signed-in user in a hidden tab,
expiry during slow reads, delayed group updates and long membership histories.
