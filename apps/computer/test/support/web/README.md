# Web request fixtures

These helpers test how the Computer follows a link and stores the reply through its gateway.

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

[Fetch tests](../../web/web-fetch.test.ts) follow redirects and refusals.
[Storage tests](../../web/web-storage.test.ts) run the helper inside a temporary Docker container.

## How to run or test it

From the repository root with Docker running, use

```sh
nice -n 10 npx vitest run apps/computer/test/web/web-storage.test.ts
```
