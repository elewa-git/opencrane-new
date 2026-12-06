# CI fixes

## Findings and fixes

- PASS: reproduced the CI grouping failure with
  `nice -n 10 node --test scripts/ci/*.test.mjs`. It named
  `infra/dev-stack/terminal-masking-journey.test.ts`. This live browser journey
  needs a claimed fresh stack and private sign-in settings. The existing exclusion
  list now records that reason. Discovery and its assertions are unchanged.
- PASS: reproduced the bootstrap import failure with its existing focused Vitest
  test. The model stand-in imports `terminal-masking-example.ts`, which was absent
  from the Docker context. The root allow-list now includes that one file.
- PASS: added and committed the real Docker context test before fixing the
  allow-list. Docker refused to copy the missing helper. After the fix, the test
  copies and compares it, then proves that removing it makes import validation fail.

## Checks

- PASS: grouping and real Docker context checks twice; 59 tests per run.
- PASS: focused bootstrap and terminal tests twice; 88 tests per run.
  The prepared runs took 211.18 and 158.47 seconds.
- PASS: typecheck for all workspaces, package and dev-stack projects.
- PASS: event catalogue; 179 event types agree.
- PASS: Knip, changelog and Markdown checks.
- PASS: ESLint on the changed CI grouping file, with no warnings.
  The repository excludes infrastructure files from ESLint. A direct attempt to
  include the context test fails because it is outside the configured TypeScript
  lint projects. No lint configuration was changed.
- PASS: public privacy check and secret scan before pushing the fix.
- PASS: fetched `origin/main`; it remains the branch base. No rebase was needed.
- NOT RUN: the fresh-stack journey, as requested. It awaits the separate admission
  fix and a later journey task. No stack was claimed or changed.

The first broader test attempt failed because local NATS fixture tools were absent
and the default fixture image was older than this branch. The repository's normal
pretest command prepared the tools. The prepared runs use the exact computer image
digest pinned by this branch. No assertion, deadline or retry rule was changed.

Raw logs remain outside the repository: `initial-vitest.log`, `pretest.log`,
`node-1.log`, `node-2.log`, `vitest-1-summary.log` and `vitest-2.log`.
The first passing Vitest log was overwritten while copying the earlier failure
log; its summary records the completion output observed before that copy.

## Work log

Reproduced both CI failures, strengthened the Docker context test, fixed the
allow-list and documented why the live journey runs separately from CI.
The changes add no dependency or product logic. No check was relaxed.
