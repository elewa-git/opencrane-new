# Integration access and changes

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Tool requests](../README.md) › Integration access and changes

**Granting access to a tool server**

Choose who needs access → **Grant or revoke it** → Check the next tool call

Administrators decide who may use a tool server, and those choices must survive delays and
lost replies. These tests grant and revoke access, then check what the next reader sees. A
failure could let the wrong person change access, accept a request from a separate isolated
area or allow calls after access ended.

## What it is responsible for

Keep access checks valid when the recorded membership changes, a projection is behind
or a browser loses the reply. Reject changed targets and requests from another silo.

## Main files

- [Registration, review and publication](administration/README.md) follow each administrator request.
- [Browser checks](browser/README.md) exercise settings through Chromium.
- [Grant changes](integration-access.test.ts) check who can change access and
  recover the original command receipt.
- [Grant reads](integration-access-reads.test.ts) check who appears in a grant
  list and which candidates an administrator can select.
- [Installation details](integration-facts.test.ts) check that a reader sees
  only the current catalogue and bounded grant information.
- [Change receipts](integration-changes.test.ts) check that a later review or
  publication cannot replace the earlier record.
- [Gateway access](integration-access-gateway.test.ts) checks both the caller
  and assistant at dispatch. It also checks when a stopped call can safely be retried.
- [Fixture records](support/README.md) describe events used to make those changes.

## How it connects

The tests use real saved events and permission checks, while a local tool server records
connections to reveal any request sent after access was removed.

The HTTP tests use the real event log, PostgreSQL projections and an isolated OpenFGA
permission store. A local MCP server records each connection so the test can detect
an attempt to send a request after access ended.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations
```
