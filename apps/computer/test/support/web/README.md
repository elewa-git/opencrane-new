# Web request fixtures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Computer test helpers](../README.md) › Web request fixtures

**Testing how an assistant opens a web page**

Publish a request for a page → **Follow it through a local gateway** → Inspect the stored reply

When an assistant opens a link, the Computer sends the request through its gateway and
stores the reply in a limited folder. These helpers recreate that journey with a local site
and a test certificate. When a test using them fails, a redirect may have been handled
wrongly, a refusal missed or a storage limit exceeded.

## What it is responsible for

Send requests through a local gateway and observe replies in a limited folder.
The computer owns the rules for redirects, failures and storage limits.

## Main files

- [web-command-users.py](web-command-users.py) checks replies across separate bridge and shell users.
- [web-gateway.ts](web-gateway.ts) runs a local gateway and a site with a test certificate.
- [publish-web-request.ts](publish-web-request.ts) publishes a complete request in one rename.
- [web-storage.ts](web-storage.ts) measures the files left behind by concurrent requests.
- [storage-examples.ts](storage-examples.ts) names the three workloads used by the Docker helper.

## How it connects

Fetch tests use the helpers to follow redirects and refusals, while storage tests measure
files left by several requests running together.

[Fetch tests](../../web/web-fetch.test.ts) follow redirects and refusals.
[Storage tests](../../web/web-storage.test.ts) run the helper inside a temporary Docker container.

## How to run or test it

From the repository root with Docker running, use

```sh
nice -n 10 npx vitest run apps/computer/test/web/web-storage.test.ts
```
