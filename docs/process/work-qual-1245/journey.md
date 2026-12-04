# Restore onboarding and Memory from a pilot backup

Overall: **PARTIAL**. The source journey passed and the missing-key restore
refused. The complete restore is **NOT RUN** after an evidence-harness failure.
Journey-only run 2 also stopped in the browser harness before backup.
No product defect was established. See [run 2](#journey-only-run-2).

The 4 December 2026 run uses
`edc5c6c49d52aace53250db31d1b32f59d6db61d`, following
[issue #1245](https://github.com/elewa-git/opencrane-new/issues/1245) and the
[slice 2 receipt](../work-onboard-1195-s2/journey.md). No product code changed.
CI approved the exact branch and commit:
[application](https://github.com/elewa-git/opencrane-new/actions/runs/47278969246)
and [scanner](https://github.com/elewa-git/opencrane-new/actions/runs/47280601788).
Both had unexpired approval and image artifacts before preparation.

## Packaged journey — run 1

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

## Journey-only run 2

Overall: **FAIL** for the attempted journey, **NOT RUN** for complete restore.
The owner authorised this as journey-only run 2, outside the rework count.
One slice and one rework remain recorded; no product code changed.

Used the same approved product commit and unexpired application and scanner
artifacts as run 1. Saved the receipt tip on a backup branch, ran from the
approved product commit, then restored the receipt tip.

| Step | Result | Evidence |
| --- | --- | --- |
| kubectl command correction | PASS | Client v1.37.1 and server v1.37.0+k3s1. Checked version and help. Replaced unsupported `get --resource-version` with `get --raw` and an API watch query containing `resourceVersion`. A one-second live watch command succeeded. |
| Slot gate | PASS | Sampled slot 1 and load every 30 seconds. Restarted the quiet interval when load reached six. Claimed after 329 consecutive quiet seconds, with 64 GB free and DiskPressure False. Pilot slot 2 was excluded as instructed. |
| Fresh package | PASS | Prepared approved images, installed empty storage and passed package-check. Used the documented development-host exception for swap and crash dumps. |
| Survey and persona at 1280 px | PASS | Saved all four survey steps, approved persona r1, completed welcome, read back setup and saved two Memory facts with reload. |
| Survey and persona at 390 px | PASS | Saved all four survey steps and approved persona r1. |
| Welcome completion collector at 390 px | FAIL | Timed out clicking “Check completion” at browser.mjs:139. The captured page already showed “Completed” and “Welcome complete”; that button had disappeared. The screenshot also showed “List choice unavailable”. No cause for that message was established. |
| Verified backup in run 2 | NOT RUN | The browser process exited before the scheduled-backup step. The installer's startup backup does not qualify this step. |
| Forget after backup in run 2 | NOT RUN | No journey backup was selected. |
| Complete restore in run 2 | NOT RUN | Recovery installation and restore Job were never started. |
| Restored survey, persona and forgotten-fact checks at both widths | NOT RUN | No restored-content screenshots exist. |
| Log preservation | PASS | Saved startup and service logs before package teardown. Raw files remain private. |
| Final teardown | PASS | The driver terminated during its initial cleanup. Ran an explicit final down command successfully; slot 1 was free, its package namespace absent, 60 GB free and DiskPressure False. |

[Captured 390 px page after the collector timed out](run-2/welcome-completed-390.png).
The page demonstrates completion appeared; the collector failure does not establish
an onboarding or restore product defect. Stopped without retries, longer timeouts,
product edits or another harness correction. The requested kubectl correction is
in the private harness only. Its recovery use was **NOT RUN**.

The source claim began at 07:36:58 UTC on 4 December 2026. Package startup ran from
07:38:04 to 07:43:47; the browser began at 07:43:54 and entered failure cleanup at
07:45:45. Logs were retained before teardown, and final slot release was verified
before 07:48 UTC. This run used about 0.5 agent-hours, bringing the
reported ticket usage from 0.9 to about 1.4 hours of its four-hour limit.
Model spend was 0 cents. The real-provider guard was not unset.
The owner stack and live pilot were not touched.

Own checks: **PASS** typecheck, event catalogue (179 types) and Knip.
Changelog and process-receipt privacy checks also **PASS**.
**PASS** Markdown lint, public privacy and secret scan. Visually inspected the
new failure screenshot before publication. **NOT RUN** root tests, scoped ESLint
(no repository code changed), ordinary development-stack journey and an independent
review of this receipt-only update.

Private raw evidence for this attempt is grouped under `journey-run-2`:
`journey-driver-run-2.log`, `slot-wait-run-2-source.log`, `browser.log`,
`failure-source.json`, `package-up.log`, `pods.log`, `events.log`,
service logs, `package-down.log` and `down-final.log`.
