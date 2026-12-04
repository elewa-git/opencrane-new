# Restore a verified scheduled backup

Journey on a fresh dev stack: **PASS**. The fresh source backup restored into
fresh recovery storage. All four survey answers, approved persona and surviving
Memory fact were read at 1280 and 390 px. The later forgotten fact stayed absent
from lists and search. Withholding the encrypted key part kept the server closed.
The earlier survey failure and phone collection gap remain recorded below.
See [the final fresh recovery](#final-fresh-recovery-and-screenshots).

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

Set directories use mode 0700 and part files mode 0600, owned by the package's
node user. The encrypted member-key file holds a 12-byte random nonce, encrypted
JSON and a 16-byte authentication tag. The JSON has personal and Memory key maps;
an empty Memory value records a deleted key. Current evidence files remain beside
the set, and their exact metadata bytes are bound to the current encrypted keys.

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
its manifest or weakening recovery checks. Recovery still requires the recorded
image pins; the live pilot was not updated or restored.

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
- **PASS** Web build, all 1,729 web tests, and the 70 changed survey/private-reply
  tests in a focused run and again in that full web run. Both new regressions were
  seen failing and committed before their fixes.
- **PASS** Licence checker, 85 licence tests and five application-approval tests.
- **NOT RUN** A local full root test suite. Exact-head CI passed the full suite.
- **PASS** Final packaged journey, including visible Memory and search at both
  widths. The first attempt failed and the second had incomplete phone evidence.

Raw logs and archives remain outside the repository. Relevant file names are
`tests-red-corrected.log`, `old-archive-before.log`, `old-archive-after.log` and
`tests-green-1.log`.

## Dependency audit before image approval

The first pushed commit's CI stopped at the shipped dependency audit. The audit reported security advisories against the locked DOMPurify version
3.4.17, including [the template protection bypass](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j).
Updated only that lockfile entry to 3.5.1, within Mermaid's existing version range.
Its declared licence remains `MPL-2.0 OR Apache-2.0`; both are OSI-approved.
No dependency was added and no audit rule changed.

The audit now passes the required high-severity threshold. Three existing
moderate findings remain outside this fix. Web build, all 1,729 web tests and full
typecheck pass with the updated package. A stale local npm package cache
was corrected before those runs; the earlier web runs were stopped and are not
counted. Relevant private log names are `ci-checks.log`, `audit-red.log` and
`audit-green.log`.

The first updated application approval refused the old DOMPurify version in the
licence inventory. Its exact version now matches the updated package. The
Apache-2.0 licence choice is unchanged. The approval checks, image pins and
published approval records were not changed. CI approved the exact tested commit below before installation.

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

## Second source and recovery

Used `88bb014e7a91062fdbf0687c7d4a3fd02d6650b7`, with green
[CI](https://github.com/elewa-git/opencrane-new/actions/runs/47315861092),
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/47315851055)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/47315857210).
Each claim checked the exact branch and commit, successful runs and two unexpired
artifacts per approval. The same images and backup encryption key were used throughout.

1. **PASS** Claimed fresh source storage at 10:57:25 UTC after 1,441 quiet seconds,
   with 59 GB free and DiskPressure False. Package-check and desktop onboarding passed.
   [Survey](attempt-2/survey-1280.png), [persona](attempt-2/persona-1280.png),
   [two facts](attempt-2/memory-1280.png).
2. **PASS** The CronJob-created backup matched catalogue list and show: 70 events,
   19 checkpoints, all four parts and 455 encrypted key bytes. Memory reached
   position 70. The startup backup was excluded.
3. **PASS** Forgot Maple after that backup. Cleanup completed and reload showed
   only the agenda fact: [later forget](attempt-2/forgotten-1280.png).
   Exported current evidence at position 73, including the forget at position 72.
   Saved screenshots and logs before both source teardown commands exited zero.
4. **PASS** Claimed fresh recovery storage at 11:15:30 UTC after 327 quiet seconds,
   with 56 GB free and DiskPressure False. Namespace and volumes differed from source.
   The withheld-key refusal and complete restore passed again.
5. **PASS** All four survey answers and approved persona matched the source at
   both widths. Desktop Memory survived reload, and the forgotten fact was absent
   from lists and search.
6. **PARTIAL** Screenshot inspection found that resizing closed the responsive
   Memory drawer. The phone [Memory](attempt-2/restored-memory-390.png) and
   [search](attempt-2/restored-search-390.png) images show the workspace instead.
   These images do not qualify phone Memory. Both recovery teardown commands
   exited zero before another fresh recovery was prepared.

## Final fresh recovery and screenshots

The collector now loads the workspace at each width, opens its Memory drawer,
reloads and opens it again, checks visibility and the surviving fact, then checks
that search cannot find Maple. These are read-only actions. No phone onboarding
or Memory write was repeated. No product code or approved image changed.

| Step | Result | Evidence |
| --- | --- | --- |
| Fresh recovery gate | PASS | Claimed slot 1 at 11:31:49 UTC after 330 quiet seconds, with 56 GB free and DiskPressure False. Exact-head approvals and artifacts checked again. |
| Fresh storage and complete set | PASS | Different namespace and volume identities from the fresh source; the same verified archive and later deletion evidence imported. |
| Withheld encrypted key part | PASS | `member_keys_unavailable` at stage `backup`. Zero server Pods and ready endpoints before and after; continuous watch stayed alive and captured zero events. |
| Complete restore | PASS | Restore Job completed at sequence 70. Reading opened; effects stayed held. |
| Survey and persona | PASS | Four answers and approved revision r1 matched the source. Saved survey pages opened successfully at 1280 and 390 px. |
| Memory lists and search | PASS | The agenda fact remained after reload at each width. Maple was absent from each list and search. The phone Memory drawer is visible in the final images. |
| Screenshots, logs and teardown | PASS | Copied images and retained startup/service logs before cleanup. Browser, package-down and down recorded exit zero. Final check: slot 1 free, namespace absent, 56 GB free and DiskPressure False. |

The short outer launcher returned 143 after the child recorded successful browser
checks and cleanup. The separate final slot and namespace checks above confirmed
release. The raw launcher result is retained privately; it is not reported as exit zero.

| Restored view | 1280 px | 390 px |
| --- | --- | --- |
| Survey: name | [Screenshot](attempt-3/restored-survey-step-1-1280.png) | [Screenshot](attempt-3/restored-survey-step-1-390.png) |
| Survey: work | [Screenshot](attempt-3/restored-survey-step-2-1280.png) | [Screenshot](attempt-3/restored-survey-step-2-390.png) |
| Survey: style | [Screenshot](attempt-3/restored-survey-step-3-1280.png) | [Screenshot](attempt-3/restored-survey-step-3-390.png) |
| Survey: tasks | [Screenshot](attempt-3/restored-survey-step-4-1280.png) | [Screenshot](attempt-3/restored-survey-step-4-390.png) |
| Approved persona | [Screenshot](attempt-3/restored-persona-1280.png) | [Screenshot](attempt-3/restored-persona-390.png) |
| Surviving Memory | [Screenshot](attempt-3/restored-memory-1280.png) | [Screenshot](attempt-3/restored-memory-390.png) |
| Forgotten-fact search | [Screenshot](attempt-3/restored-search-1280.png) | [Screenshot](attempt-3/restored-search-390.png) |

[Small result summary](result.json). All published images were checked, including
byte comparisons for identical captures. They show disposable accounts and
fictional answers and facts. Every install used the documented host-risk exception
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366`. Real-provider spend was
0 cents; the fleet marker remained set. The live pilot and owner stack were untouched.

Raw evidence stays outside the repository. Final groups are `journey-attempt-2`
and `journey-phone-recovery`; names include `journey-driver-attempt-2.log`,
`journey-driver-phone-recovery.log`, `restore-complete-set.log`,
`restore-without-keys.log`, `server-pod-watch.json`, `browser.log` and `status.log`.

## Code cleanup and size

Reused the shared projection list for backup waiting, validation and replay.
Extended the existing survey parser with the server's three welcome states.
Removed unnecessary async test wrappers and unbound mock references. Replaced the
empty-storage assertion with comparisons of every stored key and value. No new
production function, dependency, abstraction or size exception was added.

Shipped-code change: 11 added plus deleted lines across the projection list,
survey parser and licence-inventory version. The root lockfile has six additional
metadata lines changed. Tests, guides, release note, receipts and screenshots are
excluded. One slice stayed within the six-hour limit. No independent review was run.
