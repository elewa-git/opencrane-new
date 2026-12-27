# Assistant sessions

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Assistant sessions

**Running an assistant's turn**

Receive a turn for the assistant → **Build its instructions and choose a process** → Start Codex with those settings

Each assistant turn needs the right instructions, tools and process before Codex can begin.
These checks cover how the Computer puts those settings together, and some use the installed
program to confirm the result. A failure could mean that an assistant starts with the wrong
brief, sees the wrong tools or runs in the wrong process.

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

Developers changing the Computer's Codex code use these results to see whether a session
still receives the settings intended for its turn.

Follow the checks into [the codex code](../../src/codex/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/sessions
```
