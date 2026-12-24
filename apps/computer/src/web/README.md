# Web access for an assistant

Handle requests for web pages made by the assistant's command line.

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

The [gateway proxy](../gateway/README.md) owns the live permission. The [test
fixtures](../../test/support/web/README.md) supply local sites, redirects and a small exchange
volume.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/web/web-fetch.test.ts
```
