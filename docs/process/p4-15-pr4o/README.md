# Correct on a private thread

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Correct on a private thread

**Correcting a personal memory**

Load the saved fact → **Replace it with Correct** → Return a receipt for the new version

Personal details change, and an assistant should be able to replace a fact that is out of
date. This record explains how a private thread corrects one loaded fact while keeping its
other references. The feature stays switched off for deployments, and live checks are
unfinished.

The memory backend receives the correction through the gateway, saves the new version and
returns a receipt without the fact's text.

## What this is

Correct replaces a loaded personal fact and returns its saved receipt.
It keeps every other loaded reference. The old turn cannot release a reply based on
that replaced revision. Deployment admission remains disabled.

## Where it fits

The existing private thread sends Correct through its proxy and gateway.
The memory backend checks the turn and saves one event.

```mermaid
flowchart LR
  server["Server"] -->|offers checked tools| computer["Private thread"]
  computer -->|calls Correct| proxy["Local proxy"]
  proxy -->|forwards the bound call| gateway["Gateway"]
  gateway -->|sends the signed request| backend["Memory backend"]
  backend -->|saves one revision| events["Event store"]
```

## What it is responsible for

- Keep the correction within the requester's personal memory.
- Check the target revision and every other loaded reference.
- Refuse saved withdrawal before the final append, even if local removal is delayed.

## Processes it handles

A correction saves revision two after revision one. Its receipt contains no fact text.
A lost reply can be resolved through original-command status without submitting again.
Forget and shared writes remain held. Live deployment checks remain unfinished.

## How to run or test it

The backend fixture uses disposable services and a scripted native peer without model calls.
The [test record](README.robot.md) lists commands and untested conditions.

## Where to read more

The [chat contracts](../../../apps/server/src/chat/README.robot.md) describe preparation.
The [memory contracts](../../../apps/server/src/memory/README.robot.md) describe persistence.
