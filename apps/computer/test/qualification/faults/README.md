# Private process failures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Computer image checks](../README.md) › Private process failures

**Checking that private work leaves nothing behind**

Crash a small test process → **Search for files it left** → Report leftovers or unreadable folders

A process that stops unexpectedly can leave a dump file containing private information.
These checks cause a controlled crash in the test environment, compare the files found
before and afterwards, and search for known sample values. A failure could mean that private
data survived the crash, or that part of the system could not be inspected.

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

The fault tests build the small crashing program in a temporary folder, and the full image
check runs it again inside a temporary Computer.

The [fault tests](../../isolation/private-fault.test.ts) compile the fixture in a temporary folder.
The full image check also runs the fixture inside the temporary Computer.

### Business logic

- An unreadable directory counts as a failed check because it could conceal a leftover file.

## How to run or test it

Run `nice -n 10 npx vitest run apps/computer/test/isolation/private-fault.test.ts` on Linux with GCC.
