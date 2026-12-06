# Lost reply package journey

**Journey on a fresh dev stack: NOT RUN.** Run 2 did not start.

## Previous run

- Run 1 installed on slot 1 and signed in at 1280 px.
- The new member's welcome survey appeared, but the capture runner waited for the
  workspace instead. It sent no message, so Retry, reload and the 390 px view were
  not checked.
- No product behaviour or defect was observed.

## Run 2

- The capture runner now uses the shared persona helper after the first sign-in,
  then opens the workspace. It completes the survey once before the later mobile
  sign-in.
- CI for pushed head `62a89b581` was still running at the 55-minute stop.
- The private package values file for slot 1 was not available. Slot 1 remained free;
  no package was installed and no screenshots were written.
