# Request and response fixtures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › Request and response fixtures

**Handling a request to the Server**

Choose a small example request → **Send it through the Server's sign-in and request checks** → Compare the response with the expected result

The Server needs to check who is asking and what they sent before it acts. These shared
examples give tests a small request, a file that should be refused and a way to check
replies. A failure could mean that the wrong request was accepted or that a response had an
unexpected form.

## What it is responsible for

Supply small request examples, a refused file and a check for object responses shared by
HTTP tests.

## Main files

- [write-route-body.ts](write-route-body.ts)
- [record.ts](record.ts)
- [refused-files.ts](refused-files.ts)

## How it connects

Request tests send these examples to the Server and use the shared response check to examine
the reply.

[Request tests](../../identity/README.md) use the examples to exercise session and route
checks.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity/write-routes.test.ts
```
