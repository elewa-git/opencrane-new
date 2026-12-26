# Tool credentials

A hosted tool may need a credential before it can start. An administrator
needs to know whether the requested method is supported before approving it.

## What it is responsible for

Check what the tool declares. Leave connections for individual members to
[Accounts](../accounts/README.md) and credential storage to
[Secrets](../../secrets/README.md).

## Main files

Use [Startup credentials](startup/README.md) to check the declaration and
record a refusal when a tool asks for a lasting secret.

## How it connects

[Catalogue](../catalogue/README.md) shows the status of a registered tool.
[Agent Gateway](../../../apps/agent-gateway/README.md) checks the same
declaration before installation. Both read the same
[credential fields](../../events/tools/credentials/README.md).

## How to run or test it

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/startup
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue/installation/startup-mcp.test.ts
```
