# Customer sign-in setup

Journey on a fresh dev stack: NOT RUN.

The source change is ready for the slot-1 package journey. The journey is waiting
for exact-source CI image approvals and the required five-minute quiet period.
Slot 2 is the live pilot and is excluded.

## Source checks

- PASS: the setup tests cover production settings, development exceptions,
  unchanged reruns, changed settings, interrupted setup and terminal output.
- PASS: the token and ownership tests ran twice, 24 tests each time.
- PASS: the package preparation and preflight checks, 135 tests.
- PASS: the refusal tests fail when the shared public-settings guard is bypassed.
  The guard was restored and the setup tests passed again.
- PASS: ESLint on changed application code, Knip, event catalogue, changelog,
  Markdown, README contracts and recorded whole-stream reads.
- PASS: the workspace, package and development-stack typechecks.

## Planned fresh journey

1. Check free disk space, DiskPressure, slot ownership and host load before claiming slot 1.
2. Prepare a fresh package using the exact approved source and the free model stand-in.
3. Use a local HTTPS proxy and a temporary app in the permitted development organisation.
4. Run the setup command in a terminal. Keep its output in memory only.
5. Sign in and claim once. Refuse a second claim and a different organisation pin.
6. Send and read a completed chat at 1280 px and 390 px.
7. Rerun setup. Check unchanged credentials and read both saved chats again.
8. Copy safe evidence and screenshots, then remove the package and release slot 1.

No independent review is claimed by this receipt.
