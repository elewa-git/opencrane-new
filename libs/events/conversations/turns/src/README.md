# Turn validators

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Assistant turns](../README.md) › Turn validators

**Validating assistant turn records**

Load author and text rules → **Check lifecycle and messages** → Attach validators in registry

Readers rebuild an assistant's turn from its saved records, so each record needs the right
fields. These files check starts, interruptions, stop requests and outcomes separately from
posted messages, replies and reasoning summaries. The caller decides whether a turn can
start or continue.

## What it is responsible for

Validate the records used to reconstruct the turn and its messages.
The caller decides whether the turn can start or continue.

## Main files

- [Shared fields](fields.ts) names the turn, its status, execution limits and message formats.
- [Lifecycle](lifecycle.ts) checks starts, interruptions, stop requests and outcomes.
- [Messages](messages.ts) checks posted text, attachments, replies and reasoning summaries.
  [Message types](messages.types.ts) describe a post after those checks.

## How it connects

[Shared fields](../../../fields/README.md) supplies identifiers and failure codes.
[Envelope](../../../envelope/src/envelope.ts) names the accepted kinds of author.
[Conversation text](../../prose/README.md) limits the saved words.
The [registry](../../../main/src/registry.ts) associates each check with an event.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
