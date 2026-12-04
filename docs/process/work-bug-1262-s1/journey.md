# Restore a verified scheduled backup

Journey on a fresh dev stack: **FAIL** on the first attempt. Complete restore and
the withheld-key refusal passed. Reopening the saved survey failed in the browser.
The parser fix and a fresh repeat are in progress.

## Why restore refused the backup

The complete archive saved by qualification run 3 reproduces the failure:
`Checkpoint inventory differs`. Scheduled backup reads every saved projection
checkpoint from PostgreSQL. Restore checks those names against
`pilotProjectionNames`. That list omitted `addon-requests` and
`personal-tool-permissions`, although the ordinary catalogue worker creates and
updates both. The saved set has 19 checkpoints; provider-mode restore expected 17.
The refusal happens before restore changes data or opens the server.

The same omission also left both tables out of replay. Adding their existing
projections to the shared list fixes backup waiting, restore validation and replay
together. The exact-inventory check remains in place.

The saved archive and current code were compared as follows:

| Item | Scheduled backup writes | Restore checks | Finding |
| --- | --- | --- | --- |
| Layout | A private backup directory with `manifest.json`, `events`, `database`, `files` and `member-keys`. Current deletion evidence sits beside that directory. | Private directories, regular files, ownership, modes and named parts. | PASS for the saved complete set. |
| Part bytes | Integer lengths and SHA-256 in the manifest. The catalogue reads each part back. | Lengths and SHA-256 again, with matching backup ID and event position. | PASS; no archive conversion was needed. |
| Member keys | AES-256-GCM, bound to silo, backup ID and event position. | Authentication before use, then current Memory deletion evidence. | PASS for the saved complete set. Missing keys and evidence still refuse. |
| Package and data metadata | Eight image pins, timestamps, stream configuration and positions, four database names, LSN, OpenFGA references and file inventory. | Matching pins, ordered dates and complete data inventories. | PASS after correcting the projection list. |
| Checkpoints | All installed readers, Memory and dispatcher: 19 in provider mode. | The shared list previously named only 17 of those readers. | FAIL before the fix; PASS afterwards. |

The 2 December operator receipt records that the missing `pilot-backup-key`
Secret was supplied before the pilot update proceeded. The Jobs use its
`credential` field as a raw 32-byte encryption key. This failure is separate:
missing or unusable key material reports `member_keys_unavailable`, while the
complete run-3 archive passes key authentication and reaches the checkpoint check.

**Live pilot impact:** its current nightly backups include these two installed
projections, so the unchanged restore code rejects them too. The saved bytes are
not shown to be corrupt. No command was run against the live pilot and no pilot
private files were read. A restore of the pilot's own archive is **NOT RUN**.

The saved run-3 set passed the corrected validator with its original image pins:
70 events, 19 checkpoints, all four parts, one personal key and three checked
Memory keys. This checks compatibility with the existing archive, without editing
its manifest or weakening recovery checks.

## Checks

Own checks only; no independent review is claimed.

- **PASS** Test-first reproduction, committed before the production fix. Valid
  scheduled archives in both model modes fail with `Checkpoint inventory differs`;
  replay fails because `addon_requests` is absent. Lagging-reader tests also expose
  both omitted readers. Initial fixture mistakes were corrected before accepting
  the red result.
- **PASS** Focused backup and restore suite: 106 tests. The two final runs of the
  changed files each pass all 43 tests. These include both model modes and the
  missing-key and missing-evidence refusals.
- **PASS** Full workspace, package and dev-stack typecheck; event catalogue
  (179 types); Knip; changelog; scoped ESLint; Markdown lint; public privacy;
  process receipt privacy; secret scan. The normal ESLint configuration excludes
  infra, so the same rules were run with the package TypeScript project.
- **NOT RUN** Web tests and build are in progress for the dependency update below.
  No full root test suite was run.
- **PARTIAL** First packaged attempt: restore and approved persona passed; the
  survey screen failed before restored Memory collection. See the step results below.

Raw logs and archives remain outside the repository. Relevant file names are
`tests-red-corrected.log`, `old-archive-before.log`, `old-archive-after.log` and
`tests-green-1.log`.

## Dependency audit before image approval

The first pushed commit's CI stopped at the shipped dependency audit. Two
DOMPurify template-sanitising advisories now affect the locked version 3.4.17.
Updated only that lockfile entry to 3.5.1, within Mermaid's existing version range.
Its declared licence remains `MPL-2.0 OR Apache-2.0`; both are OSI-approved.
No dependency was added and no audit rule changed.

The audit now passes the required high-severity threshold. Three existing
moderate findings remain outside this fix. Web build, all 1,726 web tests and full
typecheck pass with the updated package. A stale local npm package cache
was corrected before those runs; the earlier web runs were stopped and are not
counted. Relevant private log names are `ci-checks.log`, `audit-red.log` and
`audit-green.log`.

The first updated application approval refused the old DOMPurify version in the
licence inventory. Its exact version now matches the updated package. The
Apache-2.0 licence choice is unchanged. The approval checks, image pins and
published approval records were not changed. CI must approve this new commit
before installation.

## First packaged attempt

Used product commit `4eb08dbd7e55a97b6bc184e7c3b010b423f05259`, with green
[CI](https://github.com/elewa-git/opencrane-new/actions/runs/47304830226),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47304816820)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47304822465).
Both approvals had unexpired image and approval artifacts before each claim.

| Step | Result | Evidence |
| --- | --- | --- |
| Fresh source gate | PASS | Slot 1 free; 327 quiet seconds, 64 GB free and DiskPressure False. Claimed at 09:47:10 UTC. |
| Source package and desktop onboarding | PASS | Fresh storage, package-check, four saved answers, persona r1 approval, welcome completion and two facts after reload at 1280 px. |
| Scheduled verified backup | PASS | CronJob-created Job; its backup ID matched catalogue list and show. All four parts, 70 events, 19 checkpoints and 455 encrypted key bytes. |
| Later forget and deletion evidence | PASS | Forgot Maple after backup, confirmed cleanup and its absence after reload, then exported current evidence while source writes were stopped. |
| Source teardown | PASS | Saved screenshots and logs first. Package-down and down exited zero. |
| Fresh recovery gate | PASS | Slot 1 free; 328 quiet seconds, 59 GB free and DiskPressure False. Claimed at 10:05:33 UTC. Different namespace and volume identities. |
| Withheld-key refusal | PASS | `member_keys_unavailable`, stage `backup`; zero server Pods and ready endpoints before and after, and an uninterrupted Pod watch with no events. |
| Complete restore | PASS | The complete archive imported, the restore Job completed at sequence 70 and the server became ready for reading. |
| Restored setup and persona | PASS | The four answers and approved persona matched the source. Approved persona screenshots at 1280 and 390 px. |
| Saved survey screen | FAIL | The API returned HTTP 200, but the browser rejected its `completed` state and showed a load failure. |
| Restored survey screenshots and Memory | NOT RUN | Collection stopped at that failed survey read. |
| Recovery teardown | PASS | Startup and service logs retained before cleanup. Package-down and down exited zero; slot 1 was free. |

Screenshots: [initial survey](attempt-1/survey-1280.png),
[persona before approval](attempt-1/persona-1280.png),
[two facts](attempt-1/memory-1280.png), [later forget](attempt-1/forgotten-1280.png),
[restored persona at 1280 px](attempt-1/restored-persona-1280.png),
[restored persona at 390 px](attempt-1/restored-persona-390.png), and
[survey load failure](attempt-1/survey-load-failed-1280.png).

The survey screen accepted only the states before welcome started. The server
also returns `welcome_active`, `completion_pending` and `completed`. The failing
regression opens all four saved answers in each of those states, without posting
commands. The fix adds those existing states to the screen's parser. The server's
recovery write refusal remains unchanged.

The full web suite also exposed an old test assumption: the private-reply check
expected all browser storage to be empty, including unrelated saved settings.
Seeding one local and one session setting reproduced that failure by itself.
The test now checks every stored key and value before and after reply delivery
and its duplicate. It removes only its own fixture settings afterwards. No chat
product code changed, and a private reply writing any storage still fails the test.

Both installs used the documented development-host risk exception for swap and
crash dumps. Model spend was 0 cents with the free stand-in; the fleet marker
remained set. No phone onboarding was repeated. Raw logs, browser sessions and
archives remain private. Names include `journey-driver.log`, `restores.log`,
`restore-without-keys.log`, `restore-complete-set.log` and `browser.log`.
