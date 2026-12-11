# Last operator run

Date: 11 December 2026. Requested branch head:
`e31a06e3a2b001ca89e8751cb08017952f30d344`.
Product code is unchanged from `3fd277a75b3f98f619f2f04dc2cdb4a762640bf5`.
Previous release: `305e1e7ebe4885846394e0548121612a005c1fed`.

| Step | Verdict | Summary |
| --- | --- | --- |
| 1. Check approvals | PASS | Both old-release and target approval workflows succeeded; approval and image artifacts are present and unexpired. CI for requested head `e31a06e3a` passed. |
| 2. Install previous release on slot 1 | FAIL | Detached worktree and dependency installation passed. The directory was checked to end in `dev-stack-1`. `claim.sh --id 1` returned 1 while another run in `catalogue-1296-s1` held the slot lock for `up --fresh`. No claim or package was created by this run. |
| 3. Run guarded update | NOT RUN | Installation was blocked. Approval fetching also refuses a detached checkout because it needs a named branch; the requested exception remains unanswered. |
| 4. Check health, stand-in turn and environments | NOT RUN | Helpers passed syntax checks only. No live check or screenshot is claimed. |
| 5. Check scanner refusal and successful update | NOT RUN | No update command ran. |
| 6. Tear down and confirm slot free | NOT RUN | This run did not own the slot. It remains occupied by the other run; its stack was left alone. Only this run's queued status command was stopped. |

Update duration: **NOT RUN**.

Models restarts: **NOT RUN** (expected 0). This run created no models container.

Overall live evidence: **FAIL**. No local `main` ref moved. The release branch
was retained. Slot 2, its forwarder and private files, the owner stack and port
44200 were untouched. No secret value was printed. Every shell exported
`DEV_STACK_ID=1`; every stack command explicitly selected `--id 1`.
Real model calls and model spend were zero. No root test suite or fleet batch ran.

Before another attempt, the orchestrator needs to release slot 1 and resolve
the conflict between detached-only worktrees and the approval helper's required
branch name. The prepared helpers remain outside the repository for that attempt.
