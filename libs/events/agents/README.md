# Agent event checks

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Agent event checks

**Recording assistant and onboarding changes**

Record an agent change → **Check its saved fields** → Read it during replay

When someone sets up an assistant or completes onboarding, commands and history readers must
agree on what happened. This area checks saved ownership, starting access grants and
settings for personal or group assistants, alongside a member's survey steps, persona
revisions and welcome answers.

## What it is responsible for

Identify the assistant and check the fields saved by [Agents](../../agents/README.md).

## Main files

[Assistant records](main/README.md) cover creation, settings, initial grants and the
two assistant kinds.
[Onboarding records](onboarding/README.md) check survey steps, persona revisions
and welcome answers saved for one member.

## How it connects

The [event registry](../main/README.md) uses these records during replay.
[Computer](../../../apps/computer/README.md) reads the kind without loading grant checks.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/agents/main/test`
from the repository root.
