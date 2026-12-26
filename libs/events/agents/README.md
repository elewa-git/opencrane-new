# Agent event checks

An assistant can belong to a member or run for a group. Commands and readers need
the same record of who owns it and what access was granted at creation.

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
