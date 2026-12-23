# Onboarding state

The name a member types can arrive before their sign-in details do. The survey
keeps their edit until they clear it or leave the page.

## What it is responsible for

- Keep an edit when a suggested name arrives late.
- Restore saved answers and clear private data when access ends.

## Main files

[Survey name tests](survey-name.store.spec.ts) exercise the draft directly.
They also check that omitting pronouns sends `null`.

## How it connects

The [Survey screen](../../src/app/features/agents/welcome/README.md) shows a member's progress.
The name draft uses Angular signals and runs in the browser. The tests use a
real input event and need no connection to the server.

## How to run or test it

From the repository root, run
`nice -n 10 npm test -w apps/web -- --watch=false --include='../state/onboarding/**/*.spec.ts'`.
