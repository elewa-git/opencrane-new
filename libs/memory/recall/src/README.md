# Preparing Recall evidence

[Memory Recall](../README.md) checks the facts behind a page for an assistant.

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

[Server](../../../../apps/server/src/memory/README.md) supplies the page and
turn. [History](../../history/README.md) confirms the saved position.
[Models](../../../models/main/README.md) checks the links and available keys.
[Memory read contracts](../../../protocol/memory/reads/README.md) name the
content states. [Tool requests](../../../protocol/tools/requests/README.md)
supply the JSON-RPC version used to measure a page.
[Initial delivery](../../initial-delivery/README.md) handles input supplied before a tool call.
[Turn privacy](../../turn-privacy/README.md) checks the later use of a saved reply.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) for both paths.
