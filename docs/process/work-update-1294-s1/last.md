# Last operator run

Date: 11 December 2026. Product code prepared for the update:
`3fd277a75b3f98f619f2f04dc2cdb4a762640bf5`.
Receipt-only branch head: `ee54ce006e4439b1665ad22860b0a282badf2784`.

| Step | Verdict | Summary |
| --- | --- | --- |
| 1. Wait for approvals | PASS | Previous release application run `48814741445` and scanner run `48814746961` succeeded with artifacts. Branch head `ee54ce006` application run `48820261603` and scanner run `48820268283` also succeeded with artifacts. |
| 2. Install previous release on slot 1 | FAIL | Slot 1 claim and `package-prepare --id 1` passed. `package-up --id 1` lacked the generated `--values` argument and refused: `Package command refused; check pins, named secrets and slot ownership`. No package was installed. |
| 3. Run guarded update | NOT RUN | Previous-release installation did not complete. |
| 4. Check readiness, `/chat`, stand-in turn and environment match | NOT RUN | No package deployment was created. |
| 5. Record rollback-impossible refusal and retry update | NOT RUN | The update command was not reached. |
| 6. Tear down and confirm slot free | PASS | `package-down --id 1`; `down.sh --id 1`; `status --id 1` returned `free`. |

Update duration: **NOT RUN** (0 seconds).

Models restarts: **0** (expected 0; no models Deployment was created).

Overall live evidence: **FAIL**. Slot 1 is free. The owner-stack boundary was
crossed during diagnostics: a helper read the owner directory's file listing and
sanitised `failure.log` after resolving the default directory without slot 1 set.
No owner command or port 44200 connection ran, and no secret value was printed.
No slot 2 command, forwarder or private file was accessed.
