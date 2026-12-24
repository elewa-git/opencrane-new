# Chat setup checks

Setup needs the provider revision and positions an administrator reviewed.

## What it is responsible for

Check the request fields and the saved replies used before enabling calls.

## Main files

- [Chat default](chat-default.ts) checks the current choice, the pause and the
  [command](chat-default.types.ts) that starts managed calls.
- [Setup](setup.ts) checks saved revisions and positions. Its
  [types](setup.types.ts) describe what the setup clients use.

## How it connects

The [provider records](../../../../events/models/providers/README.md) supply revision checks.
[Settings replies](../../providers/README.md) describe the saved change.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/chat-default/test` from the root.
