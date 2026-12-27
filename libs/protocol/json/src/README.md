# Checking decoded message values

Keep the sender's own keys for the next check.

## What it is responsible for

Walk values iteratively, track the containers currently being visited and reject cycles.

## Main files

[message-json.ts](message-json.ts) supplies the validator for extra message fields.

## How it connects

[Socket messages](../../connection/socket/src/messages.ts) use this in-memory check before the
registry selects the validator for a particular event.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-json` from the repository root.
