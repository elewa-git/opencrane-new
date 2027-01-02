# Web access for an assistant

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Web access for an assistant

**Looking something up on the web**

Assistant requests a page → **Check permission and fetch** → Return a bounded reply

An assistant working at its command line may need to read a web page. This part of the
Computer takes that request, checks it against the current permission and asks the gateway
to reach the approved site.

## What it is responsible for

The command and bridge run as different users. Exchange complete requests and bounded
replies through their shared directory.

## Main files

- [web-access.ts](web-access.ts) associates web requests with the current grant.
- [web-fetch.types.ts](web-fetch.types.ts) describes the granted request and the page bytes.
- [web-fetch.ts](web-fetch.ts) asks the gateway to reach an approved site.
- [File exchange](exchange/README.md) checks incoming requests and publishes bounded replies.
- [opencrane-web.py](opencrane-web.py) provides the installed opencrane-web command.

## How it connects

The assistant's web command places a request in a shared directory and reads the reply
there, while the gateway proxy owns the live permission.

The [gateway proxy](../gateway/README.md) owns the live permission. The [test
fixtures](../../test/support/web/README.md) supply local sites, redirects and a small exchange
volume.

### Business logic

- The command and the bridge run as different users, so they exchange only complete requests
  and size-limited replies.
- Each request is linked to the current grant, and the gateway is asked to reach approved
  sites only.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/web/web-fetch.test.ts
```
