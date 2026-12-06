# Lost reply package journey

**Journey on a fresh dev stack: FAIL.** The package installed on slot 1, but the
browser did not reach the workspace after sign-in. The lost-reply check did not run.

## Check

The intended check sends the member's first message, drops the successful reply,
recovers the connection, and selects Retry. The saved command must be reused, and
the message must appear once after reload at 1280 px and 390 px.

## Result

- The package installation and fresh-state checks completed on slot 1.
- At 1280 px, sign-in completed, but the workspace did not appear within 30 seconds.
- The browser stopped before sending a message. Retry, reload and the 390 px view
  were not run.
- No screenshot was written because the browser failed before the first capture.
- The runner cleaned up the package before service logs could be copied. Its safe
  failure summary is kept outside this repository as `journey-run.log`.
- The local host risk setting for the accepted swap check was used for this install.

The result does not confirm a product defect. It records a failed browser journey;
the reason the workspace did not appear is unknown.
