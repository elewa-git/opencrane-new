# Preparing Recall evidence

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Memory Recall](../README.md) › Preparing Recall evidence

**Answering with saved facts**

Load a page of facts → **Check references and sign proof** → Verify proof for later changes

A later correction needs to show which facts the assistant actually saw. This code checks
the records behind a page, notes the revisions returned and signs a proof for that turn. The
proof contains no fact text.

## What it is responsible for

Reject incomplete or stale references. Let a later command show which facts
the assistant received without putting the text in the proof.

## Main files

- [Events](../../../events/memory/context/src/memory-context.ts) checks a saved record before a caller uses it.
- [preparation.ts](preparation.ts) holds reads for a single signed request.
  It drops them after use or when the request expires.
- [recall-references.ts](recall-references.ts) loads the supporting records
  and checks the page position again after the last query.
- [recall-references.types.ts](recall-references.types.ts) lists the fields read from
  each table, the page and checks Server supplies for delivery, and the input
  generation and optional target that a proof must match.
- [recall-delivery.ts](recall-delivery.ts) checks the conversation and records the returned revisions.
- [recall-proof.ts](recall-proof.ts) signs and verifies revisions for one turn.

## How it connects

Server supplies the page and turn. When a later command refers to those facts, Server uses
the proof to confirm what was seen and still checks current access.

[Server](../../../../apps/server/src/memory/README.md) supplies the page and
turn. [History](../../history/README.md) confirms the saved position.
[Models](../../../models/main/README.md) checks the links and available keys.
[Memory read contracts](../../../protocol/memory/reads/README.md) name the
content states. [Tool requests](../../../protocol/tools/requests/README.md)
supply the JSON-RPC version used to measure a page.
[Initial delivery](../../initial-delivery/README.md) handles input supplied before a tool call.
[Turn privacy](../../turn-privacy/README.md) checks the later use of a saved reply.

### Business logic

```mermaid
flowchart TD
  decision{"Are the references complete and current?"} -->|Yes| yesPath["Record and sign revisions"]
  decision -->|No| noPath["Reject the page"]
```

- Incomplete or stale references are rejected, and the page position is checked again after
  the last query.
- Early reads serve one signed request and are dropped after use or expiry.

<details>
<summary>Technical details</summary>

[Memory Recall](../README.md) checks the facts behind a page for an assistant.

</details>

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) for both paths.
