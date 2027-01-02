# Initial personal memory records

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Initial personal memory records

**Bringing memory into a private chat**

Select eligible personal facts → **Record preparation and loading** → Return the recorded status

Before personal facts can inform a private answer, the server needs a reliable account of
which ones were chosen. This record describes how it saves that selection for one request
and its reply. Sending the text to a computer and enabling native memory were outside this
step.

The private chat server uses these records to track which facts were prepared and loaded.
The load command returns a status and does not return the facts.

## What this is

This folder describes how the server records the personal facts selected for a private turn.
A turn is one request and its reply. Recording facts does not send them to a computer.

## Where it fits

The server uses the existing preview and memory readers before saving event records.

```mermaid
flowchart LR
  server["apps/server<br/>private chat"] -.-> initial["memory/initial-delivery<br/>initial records"]
  initial -->|selects eligible facts| preview["memory/turn-preview<br/>bounded selection"]
  initial -->|saves references| events["Event store<br/>saved changes"]
  initial -->|checks saved deployment results| collector["private-memory-qualification<br/>deployment checks"]
  initial -.-> models["libs/models<br/>access and references"]
```

## What it is responsible for

- Record preparation and loading separately, with one append for each command.
- Check saved membership first, then the exact private turn and all selected references.
- Require complete deployment checks for the current installation and host.
- Refuse repeated loading, uncertain saves and changed facts.

Not built yet: sending the selected text to a computer or enabling native memory.

## Processes it handles

The server selects eligible personal facts and records preparation. A separate load
command checks the saved preparation and records the references. Its reply contains
status only. Replaying the events restores accounting but cannot start a turn.

## How to run or test it

Run the focused tests with the disposable PostgreSQL test connection configured:

```sh
nice -n 10 npx vitest run apps/server/test/memory/delivery/initial --maxWorkers=1
```

## Where to read more

[The contract and checks](README.robot.md) describe the limits and remaining work.
[The memory folder](../../../apps/server/src/memory/README.md) describes related commands.
