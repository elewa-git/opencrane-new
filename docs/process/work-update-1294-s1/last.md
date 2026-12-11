# Last operator run

Date: 11 December 2026. Overall live evidence: **FAIL**.

Tested target: `e06d224074496f6f8f59f5d73aa650b235eeddf3` on
`work/update-1294-s1`. Product code is unchanged from
`3fd277a75b3f98f619f2f04dc2cdb4a762640bf5`.
Previous release: `305e1e7ebe4885846394e0548121612a005c1fed`.

| Step | Verdict | Summary |
| --- | --- | --- |
| 1. Check approvals | PASS | Old-release, approved-product and exact target-head application and scanner workflows succeeded. All six runs had both artifacts present and unexpired. Target CI passed. |
| 2. Install previous release on slot 1 | PASS | Slot claimed without breaking a lock. Installed the approved old release with generated values and separate secondary settings; package check, sign-in and `/chat` HTTP 200 passed. |
| 3. Run guarded update | PASS | The documented command completed with exit 0, a verified copied backup, checked computer image and warm-up. No timeout, manual environment change or automatic rollback. |
| 4. Check health, chat and environments | FAIL | Models Ready with 0 restarts; live server and models have `MEMORY_MCP_UPSTREAM`; `/chat` HTTP 200; all 59 rendered container environments match fresh defaults; original installation identities and Secrets retained. After completing the member welcome, both desktop and phone replies failed. Computer reason: `model_error`. |
| 5. Check scanner refusal and successful path | PARTIAL | Successful guarded update PASS. Installed approval remained valid, so live expired-approval refusal was NOT RUN. No approval was changed or bypassed. |
| 6. Tear down and confirm slot free | PASS | Temporary sign-in app removed. `package-down --id 1` and `down.sh --id 1` passed; final status reported `free`. |

Update duration: **795.813 seconds — 13 minutes 15.813 seconds**.
Started 18:41:02.419 UTC; finished 18:54:18.229 UTC.

Models restarts: **0**, including the final check after both failed turns.
Final models state: **Ready**.

The old release also failed an additional baseline reply. Preservation of an
already successful reply and PDF was NOT RUN. The receipt records the helper
corrections separately: public settings on install, current cookie and invitation
controls, the required welcome, and an absent field in saved volume snapshots.
All corrected installation and environment checks passed. The final reply failures
are product outcomes, with screenshots at 1280 px and 390 px.

The same clean worktree path was used for both named revisions to preserve the
ownership guard. No local `main` ref moved; the release branch was retained.
Slot 2, its forwarder and private files, the owner stack and port 44200 were
untouched. Every shell exported `DEV_STACK_ID=1`; every stack command selected
`--id 1`. No secret value was printed. Stand-in model spend was 0 cents.
No root suite or fleet batch ran. The full live gate remains open.
