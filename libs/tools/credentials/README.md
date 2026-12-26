# Tool credentials

A hosted tool may need a credential before it can start. An administrator
needs to know whether the requested method is supported before approving it.

## What it is responsible for

Check what the tool declares. Check a member’s key before saving a private
reference. Leave account selection to [Accounts](../accounts/README.md)
and credential storage to [Secrets](../../secrets/README.md).

## Main files

Use [Startup credentials](startup/README.md) to check the declaration and
record a refusal when a tool asks for a lasting secret.
Use [Personal keys](personal/README.md) when a member connects or rotates a key.
[Registration checks](registration/README.md) identify the approved address and identity tool.
[Personal tool history](history/README.md) rebuilds the saved profile from its events.
[Personal profiles](profiles/README.md) check the account identity and save profile changes.
[Account selection](selection/README.md) checks the chosen profile against its saved review.
[Assistant consent](consent/README.md) checks which assistants can use the selected account.
[OAuth checks](oauth/README.md) validate settings and replay a recorded renewal.
[Private verification](verification/README.md) protects the candidate during the account check.
[Approval](approval/README.md) checks the saved reference without forwarding the key.

## How it connects

[Server](../../../apps/server/README.md) accepts keys from signed-in members.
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
