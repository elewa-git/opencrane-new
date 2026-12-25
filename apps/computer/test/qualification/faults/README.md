# Private process failures

Inspect files left after a test process stops unexpectedly.

## What it is responsible for

Run the controlled failure in the test environment. Treat an unreadable directory as
a failed check so it cannot conceal a file left by a private session.

## Main files

- [private-fault.c](private-fault.c) triggers a controlled fault in a short-lived fixture process.
- [private-fault.mjs](private-fault.mjs) runs the test process inside the Computer and collects
  its result.
- [private-fault-evidence.mjs](private-fault-evidence.mjs) compares the dump files found before
  and after the fault.
- [private-inventory.py](private-inventory.py) lists possible dumps and reports unreadable files
  to the test host.
- [private-scanner.mjs](private-scanner.mjs) looks for known sample values that should disappear
  after the turn.

## How it connects

The [fault tests](../../isolation/private-fault.test.ts) compile the fixture in a temporary folder.
The full image check also runs the fixture inside the temporary Computer.

## How to run or test it

Run `nice -n 10 npx vitest run apps/computer/test/isolation/private-fault.test.ts` on Linux with GCC.
