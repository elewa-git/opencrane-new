# Last operator run

Date: 11 December 2026. Tested head: `3fd277a75b3f98f619f2f04dc2cdb4a762640bf5`.

| Step | Verdict | Summary |
| --- | --- | --- |
| 1. Wait for exact-head approvals | PASS | Application run `48809127221` and scanner run `48809133078` succeeded. |
| 2. Install previous release on slot 1 | FAIL | Old scanner run `47891268431` and application run `47857261518` had zero retained artifacts. `package-prepare --id 1` refused: `Package command refused; check pins, named secrets and slot ownership`. |
| 3. Run guarded update | NOT RUN | Previous-release installation did not complete. |
| 4. Check readiness, `/chat`, stand-in turn and environment match | NOT RUN | No package deployment was created. |
| 5. Record rollback-impossible refusal and retry update | NOT RUN | The update command was not reached. |
| 6. Tear down and confirm slot free | PASS | `package-down --id 1`; `down.sh --id 1`; `status --id 1` returned `free`. |

Update duration: **NOT RUN** (0 seconds).

Models restarts: **0** (expected 0; no models Deployment was created).

Overall live evidence: **FAIL**. Slot 1 is free. No slot 2 or owner stack command
was run.
