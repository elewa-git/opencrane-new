# Tool credentials

Members connect personal accounts so an assistant can use a tool on their behalf.
Server handles setup. Agent Gateway attaches a key to an approved request.
The member and the agent can both refer to the saved account by its identifier.

## What it is responsible for

Check which credentials a hosted tool needs at startup. For a personal account,
check the reviewed destination, the account identity and the member’s consent.
[Accounts](../accounts/README.md) prepares the selected account for a turn.
[Secrets](../../secrets/README.md) holds the credential.

## Main files

Use [Startup credentials](startup/README.md) to check the declaration and
record a refusal when a tool asks for a lasting secret.
Use [Personal keys](personal/README.md) when a member connects or rotates a key.
[Registration checks](registration/README.md) identify the approved address and identity tool.
[Personal tool history](history/README.md) rebuilds the saved profile and the member’s choice.
[Personal profiles](profiles/README.md) check the account identity and save profile changes.
[Account selection](selection/README.md) checks the chosen profile against its saved review.
[Release checks](release/README.md) match the approved call to that choice before use.
[Assistant consent](consent/README.md) checks which assistants can use the selected account.
[OAuth checks](oauth/README.md) validate settings and replay a recorded renewal.
[Private verification](verification/README.md) protects the candidate during the account check.
[Approval](approval/README.md) checks the saved reference without forwarding the key.

## How it connects

[Server](../../../apps/server/README.md) checks the member’s session and sends
the unsaved key to [Agent Gateway](../../../apps/agent-gateway/README.md) over
mutual TLS. The [verification agent](../../agents/personal/verification/README.md)
can request just the reviewed identity check.
[Approver](../../../apps/approver/README.md) checks the saved references
without receiving the key. If the identity matches, Server stages the key,
checks access again and records the reference. A failed check leaves the
previous connection active.

For a later tool call, the selected account must still match the saved revision.
The caller checks permission and consent separately. See the
[setup and use diagram](../../../ARCHITECTURE.md#who-sets-a-personal-mcp-key-and-who-uses-it).

## How to run or test it

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/startup
nice -n 10 npx vitest run --maxWorkers=1 apps/agent-gateway/test/credentials
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/selection/test
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue/installation/startup-mcp.test.ts
```
