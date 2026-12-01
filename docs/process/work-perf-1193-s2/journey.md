# First computer start after package warm-up

Journey on a fresh dev stack: NOT RUN

The packaged journey waits for hosted CI and both image approvals for the pushed
product commit. The first message must reach a started computer within 20 seconds
at 1280 and 390 px. Each timing must include a one-minute host load below six.
An in-place update must meet the same limit for its next first start.

## Checks so far

- PASS: the test-first commit reproduced missing install warm-up and update image pulls.
- PASS: 42 catch-up and backup adapter tests, twice. These include stalled projections,
  Memory, routines and dispatcher progress, and closing database connections.
- PASS: focused install checks for catch-up, backup and sign-in failures.
- PASS: focused update checks for warm-up, failure reporting and image-pull refusal.
- PASS: the real image build context includes the catch-up script and its imports.
- PASS: event catalogue, Knip, changelog and README checks.
- PARTIAL: larger package tests and full typechecking are still running.
- NOT RUN: browser timings, update timings and live warm-up refusal.

The repository's ESLint configuration excludes infrastructure files. The changed
files were submitted to ESLint; it reported only that they were ignored.

## What changed

The install and update commands share one warm-up step. Scheduled backup and
warm-up share the existing checkpoint reader and manual backup runner. The computer
pull Jobs now run before upgrades as well as installs. Sign-in discovery runs after
backup has restarted the server. Recovery installs keep their empty setup.
