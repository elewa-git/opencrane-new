# Conversation file requests

The workspace, message cards and preview dialog use the same address for
a file in a conversation. Server checks access on every request.

## What it is responsible for

Keep the conversation id and path separate from the option to show a preview.
An ampersand or question mark in a filename must stay part of the name.

## Main files

[File addresses](file-url.ts) build the original and preview links.

## How it connects

[Chat](../../src/app/chat/README.md) and the [preview dialog](../../src/app/features/files/preview/README.md)
use the [file route](../../../server/src/files/README.md). A link identifies
a file but gives the reader no extra permission.

## How to run or test it

Run the [address checks](file-url.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/files/*.spec.ts'
```
