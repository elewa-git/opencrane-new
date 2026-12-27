# Reading each page of a catalogue

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Agents](../../README.md) › [Catalogue agent](../README.md) › Reading each page of a catalogue

**Reviewing a tool server's catalogue**

Read the server description → **Follow every page** → Check the full list

A tool server may split a long list over several replies, and an administrator reviewing
only the first would miss tools. This code requests the pages in order and joins them into
one complete list for review.

## What it is responsible for

Request the description and the pages in order. Return a complete snapshot
with the earliest expiry, or refuse the list.

## Main files

[discover.ts](discover.ts) follows each cursor, keeps a set of names and
checks the byte limits before returning a result.

## How it connects

Gateway chooses the server and sends each request, then receives either the finished list or
a refusal.

[Gateway](../../../../apps/agent-gateway/src/discovery/README.md) chooses the
destination and sends requests. [Tools](../../../tools/discovery/src/README.md)
checks the replies. [Event revisions](../../../events/tools/revisions/README.md)
calculate a digest from the accepted definitions.

### Business logic

```mermaid
flowchart TD
  decision{"List complete and within limits?"} -->|Yes| yesPath["Return one snapshot"]
  decision -->|No| noPath["Refuse the list"]
```

- The finished list takes the earliest expiry found among the replies.
- Tool names and total size are checked along the way, and a list that cannot be completed
  safely is refused.

## How to run or test it

Run the [catalogue agent checks](../README.md#how-to-run-or-test-it).
