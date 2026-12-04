# Restore onboarding and Memory from a pilot backup

Overall: **PARTIAL**. The source journey passed and the missing-key restore
refused. The complete restore is **NOT RUN** after an evidence-harness failure.
The single allowed rework is used. No product defect was established.

The 4 December 2026 run uses
`edc5c6c49d52aace53250db31d1b32f59d6db61d`, following
[issue #1245](https://github.com/elewa-git/opencrane-new/issues/1245) and the
[slice 2 receipt](../work-onboard-1195-s2/journey.md). No product code changed.
CI approved the exact branch and commit:
[application](https://github.com/elewa-git/opencrane-new/actions/runs/47278969246)
and [scanner](https://github.com/elewa-git/opencrane-new/actions/runs/47280601788).
Both had unexpired approval and image artifacts before preparation.

## Packaged journey

1. **PASS** Waited for free slot 1 and five minutes with one-minute load below six.
   The source claim showed 59 GB free and k3d `DiskPressure=False`.
   Installed the package in a new namespace on empty storage.
2. **PASS** Two invited members completed all four survey steps, approved persona
   revision 1 and completed welcome setup. Each saved two different Memory facts
   and saw both after reloading.
   - At 1280 px: [survey](survey-1280.png), [persona review](persona-1280.png)
     and [two facts](memory-1280.png).
   - At 390 px: [survey](survey-390.png), [persona review](persona-390.png)
     and [two facts](memory-390.png).
3. **PASS** Confirmed the nightly schedule was `0 2 * * *`, `Etc/UTC`, unsuspended.
   Moved the next run forward on this disposable installation. Kubernetes created
   the normal scheduled Job. Its exact backup ID matched catalogue `list` and
   `show`, which verified all four parts: events, database, files and encrypted
   member keys. The set held 108 events, 19 checkpoints and an 857-byte encrypted
   key archive. The Memory checkpoint matched event position 108. The installer's
   earlier startup backup was excluded.
4. **PASS** After that backup, each member forgot one fact and confirmed cleanup
   completed. Reloading showed only the surviving fact at
   [1280 px](forgotten-1280.png) and [390 px](forgotten-390.png).
5. **PASS** Suspended backups, stopped the server and dispatcher and waited for
   their Pods to disappear. Exported current Memory deletion evidence. Retained
   the complete backup and that evidence privately before removing the source
   package. Both package cleanup and slot teardown succeeded.
6. **PASS** Claimed slot 1 again after five quiet minutes. The claim showed
   57 GB free and `DiskPressure=False`. Installed recovery with the same images
   and backup encryption key. Namespace and volume identities differed from the
   source installation.
7. **PARTIAL** Imported the backup with its encrypted member-key part withheld.
   The restore Job refused at stage `backup` with `member_keys_unavailable`.
   Actual server Pod counts and ready endpoint counts were zero before and after
   the failed Job. The attempted continuous Pod watch failed because this
   `kubectl get` does not support `--resource-version`. Its failed-process check
   stopped the harness before importing the complete set. Continuous observation
   of the closed site is **NOT RUN**; the two snapshots do not prove that interval.
8. **NOT RUN** Complete restore, matching all four survey answers and each approved
   persona, surviving facts and forgotten-fact absence from lists and search after
   reloading at 1280 and 390 px. No restored-content screenshots were captured.
9. **PASS** Saved startup and service logs before recovery teardown. Both package
   cleanup and slot teardown succeeded. Final slot status was `free`, with
   57 GB free and `DiskPressure=False`.

Both installations used the documented development-host exception
`OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` for swap and crash dumps.
The free qualification model cost 0 cents. No real-provider guard was unset.
Slot 2, the live pilot, and the owner stack were not touched. The screenshots
show disposable accounts and fictional answers and facts.

## Setup and checks

- **FAIL** The first preparation attempt had a scanner approval for `main`,
  but none for the qualification branch. The private failure record contained
  only a generic error. A separate read-only approval check identified the
  scanner metadata refusal. Logs were retained before successful teardown.
- **PASS** Requested the scanner approval for the exact branch and commit through
  CI. Used a separate private output directory for the one rework attempt.
- **PASS** Full typecheck, event catalogue (179 types), Knip and changelog check.
- **FAIL** The recovery evidence harness used an unsupported watch flag. This
  was a harness error, not a demonstrated restore defect. The one-rework limit
  prevents another correction and live attempt without an owner decision.
- **PASS** Markdown lint with no file arguments.
- **PASS** Public privacy, process-receipt privacy and secret scans. Visually
  inspected all eight screenshots before publication.
- **NOT RUN** Root tests and separate ordinary development-stack journey.
  No repository code changed; scoped ESLint does not apply.

## Work log

Read the issue, builder rules, standards and package operator commands. Reused the
private browser journey with the later-forget step. Used `DEV_STACK_ID=1` and
explicit `--id 1` on every stack command. After source teardown, disk space fell
below the claim guard. Cleared the rebuildable npm download cache, returning free
space to 57 GB before waiting for the recovery claim. Source qualification ran
from 06:26:56 to 06:40:57 UTC; recovery ran from 06:51:28 to 06:55:51 UTC,
including teardown.
One slice and one rework were used, within the four-hour limit. Another live
attempt needs an owner decision on the rework limit.

Raw logs, browser sessions and operator archives stay outside the repository.
They include `journey-driver-rework.log`, `browser.raw.log`,
`scheduled-backup.raw.log`, `forget.raw.log`, `current-memory.raw.log`,
`package-prepare.log`, `diagnose-scanner.log`, `restores.log`,
`restore-without-keys.log` and `server-pod-watch.log`.
