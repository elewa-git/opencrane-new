# Assistant sessions

Build the session instructions and choose the correct process for each turn.

## What it is responsible for

The session settings determine which instructions and tools Codex receives. The native
checks use the installed executable.

## Main files

- [Assistant brief](assistant-brief.test.ts)
- [Assistant native](assistant-native.test.ts)
- [Assistant session](assistant-session.test.ts)
- [Codex config](codex-config.test.ts)
- [Session configuration](session-configuration.test.ts)

## How it connects

Follow the checks into [the codex code](../../src/codex/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/sessions
```
