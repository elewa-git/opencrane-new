# Requests and replies shared with the shell

The command runs as a different user from the bridge. A complete file in their shared
directory carries the request or reply. The shell never needs the turn credential.

## What it is responsible for

Check the file and its contents before asking the bridge to fetch a page. Limit simultaneous
requests and leave enough space to explain why a request failed.

## Main files

- [contract.ts](contract.ts) checks the request fields and names each reason for refusal.
- [exchange.types.ts](exchange.types.ts) describes the checked requests and their replies.
- [web-requests.ts](web-requests.ts) watches for complete request files and limits active work.
- [web-responses.ts](web-responses.ts) measures stored replies and publishes each one by renaming it.

## How it connects

[Web access](../web-access.ts) checks the live grant and cancels a fetch when its turn ends.
[The shell command](../opencrane-web.py) reads the completed reply from the shared directory.

## How to run or test it

Run from the repository root. The storage tests use Docker to limit the directory to 8 MiB.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/computer/test/web-{requests,storage}.test.ts
```
