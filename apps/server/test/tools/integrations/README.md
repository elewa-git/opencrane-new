# Integration access and changes

Check that only a permitted administrator can grant or revoke access to a tool server.
Compare the command receipt with the changes visible to the next reader.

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

The HTTP tests use the real event log, PostgreSQL projections and an isolated OpenFGA
permission store. A local MCP server records each connection so the test can detect
an attempt to send a request after access ended.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations
```
