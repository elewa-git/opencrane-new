# Requests and replies shared with the shell

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Web access for an assistant](../README.md) › Requests and replies shared with the shell

**Looking something up on the web**

Shell writes a complete request → **Check it and publish a reply** → Shell reads the reply

The assistant's web command and the bridge run as different users, so they pass complete
files through a shared directory. This step checks each request before a page is fetched and
stores the reply for collection. The shell never needs the turn credential.

## What it is responsible for

Check the file and its contents before asking the bridge to fetch a page. Limit simultaneous
requests and leave enough space to explain why a request failed.

## Main files

- [contract.ts](contract.ts) checks the request fields and names each reason for refusal.
- [exchange.types.ts](exchange.types.ts) describes the checked requests and their replies.
- [web-requests.ts](web-requests.ts) watches for complete request files and limits active work.
- [web-responses.ts](web-responses.ts) measures stored replies and publishes each one by renaming it.

## How it connects

Web access takes the checked request, confirms the live grant and cancels the fetch if the
turn ends, while the shell command reads the finished reply.

[Web access](../web-access.ts) checks the live grant and cancels a fetch when its turn ends.
[The shell command](../opencrane-web.py) reads the completed reply from the shared directory.

### Business logic

```mermaid
flowchart TD
  decision{"Request file valid?"} -->|Yes| yesPath["Ask for the page"]
  decision -->|No| noPath["Return the refusal reason"]
```

- The file and its contents must pass checks before any fetch, and each refusal has a named
  reason.
- Simultaneous requests are limited, and enough space is kept to explain a failure.

## How to run or test it

Run from the repository root. The storage tests use Docker to limit the directory to 8 MiB.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/computer/test/web-{requests,storage}.test.ts
```
