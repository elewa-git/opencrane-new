# Restore onboarding and Memory from a nightly pilot backup

Journey: waived by the owner on 1 Dec 2026 (option B); the packaged journey is follow-up #1245.

The 29 November 2026 fix keeps facts forgotten after a backup unreadable when that
backup is restored. The regression failed first: the production restore path
made the forgotten sentence and its search index readable again. Recovery now
checks current Memory events and encrypted revision keys from the stopped source.
It installs empty key files for forgotten text before rebuilding the Memory tables.
Missing evidence or unfinished deletion keeps the restored site closed.

## Fresh packaged journey

**NOT RUN** The requested 30-minute wait ended without all start conditions
being met. Slot 1 was free at the final check, but it was intermittently running
another development stack during the wait. The one-minute load repeatedly rose
above six, reaching 30.62; no five-minute quiet period completed. Several status
checks timed out while the host was heavily loaded. No slot was claimed and no
package was started. Slot 2, the live pilot, was not touched. There was no model
spend and no development-host exception use.

The packaged journey was not run: onboarding, the scheduled verified backup,
the later Memory forget, restore, restored survey answers and approved persona,
absence of the forgotten fact, and refusal when the backup key part is withheld
remain untested at 1280 and 390 px. No screenshots or new browser evidence were
captured. The existing images show the earlier restore behaviour and do not
qualify this fix.

The prepared journey would use application and scanner images approved for
`85c7c60de5ea7d9c8b0dd5d8722ac0ffc8437c7d`. Both approval runs passed. Their
artifacts are present and have not expired:
[application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46268441027)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46268447722).
These approvals match the complete rebased source, including the metadata
authentication fix made after the slot-wait limit. This source has not been
installed live.

The following live conditions remain untested for the new behaviour:

1. Two invited members complete onboarding at 1280 and 390 px and save two facts each.
2. The normal scheduled Job makes a backup before each member forgets one fact.
3. The source stops before its current Memory deletion evidence is exported.
4. A fresh recovery package has empty storage. It refuses a missing key part,
   then missing current deletion evidence, without opening the site.
5. The complete older backup and current evidence restore the original survey
   answers, personas and surviving facts. Forgotten facts remain absent after
   reloading at both widths.
6. The recovery package is removed and slot 1 is released.

The separate ordinary development-stack journey is also **NOT RUN**.
`up.sh --fresh`, `status.sh`, `journey.sh` and `down.sh` must all use `--id 1`
after a successful claim. The prepared packaged journey uses the free model
stand-in. No model calls were made by the new live journey; its cost is 0 cents.
The development host exception was not used because no package was started.

## Review fixes on 1 December 2026

Restore behaviour is unchanged. The test commit `34619aff0` came before the
control-flow and comment cleanup in `5767d5285`. No new restore bug was found.

1. **PASS** Real survey, persona, approval and welcome-answer events replay in
   PostgreSQL with restored personal keys. The saved approval still names the
   same persona. All four survey answers, the persona and the welcome answer
   decrypt to their original text. Each encrypted event type is also tested
   with a missing key and a wrong key. Refusal names the failed database stage,
   and the restore never calls its open operation.
2. **PASS** Source-export tests use a real NATS fixture, valid keys and a private
   output directory. They assert the exact deployment or Pod validation error.
   Running and terminating writer Pods both refuse. Once the writer is absent,
   the same fixture exports successfully. Older-history and other-silo cases
   authenticate their changed metadata and assert the history refusal itself.
3. **PASS** The cited branches and short helpers use braced blocks. Tests keep
   the same refusal and content assertions.
4. **PASS** Callbacks and mount lookups have separate names and statements.
   The long import is wrapped. The three new schemas use named parts and keep
   their validation rules.
5. **PASS** Backup-key setup, main-command inputs and preparation assertions
   have separate helpers. The large fixture is shorter than before this PR.
   Both supplied and generated backup keys remain checked. One loop checks
   both scanner and Memory imports.
6. **PASS** Comments explain that callers must authenticate decryption with
   `final()` before using plaintext, that zero replicas can leave a writer Pod
   running, and that restore must check personal keys because ordinary replay
   stores ciphertext without reading a key.

Seven temporary guard removals each made their focused tests fail because the
operation succeeded instead of refusing. They covered survey decryption,
persona and welcome decryption, the replay check, stopped deployments,
lingering Pods, older history and another silo. Each edit was restored. The raw
logs remain outside the repository as `survey-authentication.log`,
`persona-welcome-authentication.log`, `replay-authentication.log`,
`stopped-deployment.log`, `lingering-pod.log`, `older-history.log` and
`other-silo.log`.

The fetched main commit was `f29cb5d1a`. It was already included in the branch;
no rebase was needed and no rebase remains in progress.

**NOT RUN** No journey, stack startup, slot claim or browser session was run in
this round. The owner waiver above still applies. Model spend was 0 cents.

### Checks for this round

- **PASS** All 131 focused Vitest tests in eleven files, twice. The first run
  used batches of 90 and 41 tests (135 and 102 seconds). The second ran all
  eleven files together (158 seconds).
- **PASS** All 364 Node checks in the four changed files, twice after source
  edits finished (116 and 77 seconds). These include the real Docker context, both backup-key
  choices, rendered key mounts and both copied import families.
- **PASS** Full workspace, package and dev-stack typecheck.
- **PASS** Event catalogue, Knip, changelog, Markdown and whole-stream read checks.
- **PASS** Public privacy and secret scans.
- **PASS** The scoped ESLint command. Repository configuration excludes these
  infrastructure files, so ESLint does not check their functions.
- **FAIL** The first Docker copy check compared a copied comment with an edit
  made while it was running. The only difference was that comment. Source
  edits were then finished before repeating the check. The other 363 Node
  checks in that run passed. The raw log is `rework-node-1.log`.

## Earlier checks

- **PASS** All 104 tests in the seven changed Vitest files, twice. They include
  PostgreSQL replay of a backup containing a fact forgotten afterwards, missing
  current history, older history, another silo, unfinished erasure and changed
  evidence during resumed recovery. A new case also refuses altered history
  that hides an unfinished deletion.
- **PASS** All 68 packaged-fixture tests and their other consumers, twice.
- **PASS** All 411 chart and installer checks, twice. The real Docker context
  check and the four image source-review tests also passed twice.
- **PASS** Full typecheck, the event catalogue (175 types), Knip, changelog,
  Markdown, README and whole-stream read checks. Scoped ESLint passed for the
  product files it covers; infrastructure files are excluded by the repository.
- **PASS** Public privacy and secret scans, repeated before each push.
- **FAIL** An earlier broader local package run reached the unchanged route
  preparation deadline. A trace found 26 repository modules, all unchanged from
  main. It did not load the Memory key code. The hosted package checks later passed.
- **FAIL** [The earlier hosted CI run](https://github.com/elewa-git/opencrane-new/actions/runs/46256960089)
  for `9c101932c` passed its checks job, fixture jobs and test shards 2, 3 and 4.
  Shard 1 failed in two unchanged test files. The correction-delivery test expected
  an accepted correction after an unrelated Stop event but found none. The
  routine-sender saved-Denied test received `unknown` while starting its fixture.
  The focused correction case failed locally; the Denied case passed locally.
  [Main's CI](https://github.com/elewa-git/opencrane-new/actions/runs/46252011272)
  passed both files. Deadlines, access checks and assertions stayed unchanged.
  The next CI run passed on the rebased source, including those two files.
- **PASS** [Hosted CI for the final source](https://github.com/elewa-git/opencrane-new/actions/runs/46268439603).
  Its checks job, all four test shards, both fixture jobs and final file-coverage
  check passed for `85c7c60de`.

## Work log

The branch was rebased onto main. The backup-contract and README conflicts
were resolved. After main moved again, a further rebase onto
`3e7bc58caed00b9ee05a870009d50d97cd81e416` finished without new conflicts.
The failing regression (`e9e5ff5c2`) was committed before the fix (`f1a6ed0b3`).
Current revision keys stay encrypted in their separate export. Saved restore
progress records which Memory keys were checked. A resumed restore refuses
different deletion markers.

A further test (`e412ad244`) showed that changing current event metadata could
hide an unfinished deletion and make live keys acceptable. Fix `47529fa5d`
authenticates the exact event-file bytes with the encrypted key archive.
Recovery validates that same parsed copy of the history before installing target
keys. The final source includes the declaration cleanup in `85c7c60de`.

Test-first fixes also added the recovery modules to the real Docker context,
the reviewed image inventory and the shared packaged-test fixture list. The
existing README check reproduced its line-limit failure; clearer recovery text
fixed it without raising the limit. Each finding and its fix was recorded on
the draft PR. Raw logs remain outside the repository, including `slot-wait.log`,
`slot-wait-rebase3.log`, `ci-shard-one.log` and `ci-failed-cases-ready.log`.

## Earlier evidence

The [27 November receipt](https://github.com/elewa-git/opencrane-new/blob/4f947c1aa/docs/process/work-onboard-1195-s2/journey.md)
and the existing screenshots show the earlier backup and restore behaviour.
That run passed at 1280 and 390 px but did not retain a forget recorded after
the backup. It does not qualify the new rule. The capability remains unqualified.
Green CI remains required before landing. The owner waived this PR’s packaged
journey; follow-up #1245 keeps the live qualification work.
