# Lost reply package journey

**Journey on a fresh dev stack: NOT RUN.** CI failed on an unrelated server
delivery test, so the packaged journey was not allowed to start.

## Check

The package must save the member's first message even though the browser never
receives the successful reply. After the connection returns, Retry must check the
same command. The message must appear once after reload at 1280 px and 390 px.

## Checks before the packaged journey

- CI for the pushed head failed in
  `correct-backend-delivery.test.ts`: the unrelated database lock case expected
  one correction and found none.
- The same case failed when run alone against the shared disposable test
  database. It reached the assertion, so this is not a missing local test tool.
- This change only edits the package journey harness and its checks. It does
  not change the server or the failing test.
- The application and scanner image approvals passed for the pushed head, but
  CI did not pass. No fresh package was started and no browser journey ran.
- The focused package runner tests passed twice. The harness guard failed
  against the original runner for the expected reason.
