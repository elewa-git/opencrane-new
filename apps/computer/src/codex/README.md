# Codex session setup

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Codex session setup

**Getting a reply from an assistant**

Server admits a turn → **Codex receives instructions and settings** → The assistant starts its reply

Before an assistant can answer, Codex needs to know which identity to use and what this
session allows. This code chooses the instructions and environment from the facts already
admitted for the turn. It then carries requests to Codex and matches every reply to its
caller.

## What it is responsible for

Use the admitted session facts to select the instructions and environment. Send requests to
Codex and return replies to the caller that started each one.

## Main files

- [assistant-brief.ts](assistant-brief.ts) combines the base identity and approved persona.
- [codex-config.ts](codex-config.ts) chooses session instructions and process settings from
  the [admitted turn](../turns/input/turn-frame.types.ts).
- [codex-connection.ts](codex-connection.ts) matches replies to requests over the Codex pipes.
- [Codex messages](notifications/README.md) name thread operations, turns and display updates.
- [http.ts](http.ts) checks JSON objects and reads or writes bounded messages.
- [private-codex.ts](private-codex.ts) describes how to launch a private Codex child.

## How it connects

The bridge owns the active connection, and the private Memory checks in the installation
package use the same helpers.

The [bridge](../bridge.ts) owns the active connection. The [prompt files](../prompts/README.md)
supply the instructions. The private Memory checks in the installation package use the same
five helpers.

### Business logic

- The assistant's brief combines the base identity with the approved persona.
- Session instructions and process settings come from the admitted turn.
- Each reply returns to the caller that started the request, and messages have a size limit.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/sessions/assistant-session.test.ts
```
