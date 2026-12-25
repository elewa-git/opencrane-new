# Tool discovery in private sessions

Check what a fresh Codex thread can see before the first private request.

## What it is responsible for

Check the native settings and actual tool list together. A private thread can load only
the tools offered for that turn.

## Main files

- [private-config-native.mjs](private-config-native.mjs) checks the private Codex configuration
  against the installed Computer proxy.
- [private-thread-load-native.mjs](private-thread-load-native.mjs) loads a tool list on a private
  thread and checks what Codex discovers.

## How it connects

The [configuration tests](../../sessions/codex-config.test.ts) mount the configuration probe as
`/app/test/private-config-native.mjs`. Its imports refer to the neighbouring `/app/src`
directory inside the container. The thread probe uses the repository mounted at `/repo`.

## How to run or test it

With the Computer test image available, run
`nice -n 10 npx vitest run apps/computer/test/sessions/codex-config.test.ts`.
