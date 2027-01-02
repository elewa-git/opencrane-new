# Tool credentials

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Tool credentials

**Connecting a personal account to a tool**

Submit an account key → **Verify the account and save a reference** → Use the account in an approved call

An assistant may need a member's own account to read their files or calendar. These checks
confirm whose account it is, whether its address was reviewed and which assistants the
member allows. Once accepted, the key is kept in secret storage and other records use a
reference to it.

## What it is responsible for

Check which credentials a hosted tool needs at startup. For a personal account,
check the reviewed destination, the account identity and the member’s consent.
For a shared company account, read the company opt-in setting and check the saved
account and provider evidence. [Account turn preparation](../accounts/main/README.md)
supplies options and prepares personal sign-in tool servers for a turn.
[Accounts](../accounts/README.md) covers account setup, profile checks, OAuth services
and maintenance, and [Secrets](../../secrets/README.md) holds the credential.

## Main files

Use [Startup credentials](startup/README.md) to check the declaration and
record a refusal when a tool asks for a lasting secret.
Use [Personal keys](personal/README.md) when a member connects or rotates a key.
[Registration checks](registration/README.md) identify the approved address and identity tool.
[Personal tool history](history/README.md) rebuilds the saved profile and the member’s choice.
[Personal profiles](profiles/README.md) check the account identity and save profile changes.
[Account selection](selection/README.md) checks the chosen profile against its saved review.
[Release checks](release/README.md) match the approved call to that choice and record the release.
[Personal credential delivery](broker/README.md) sends the credential once for that call.
[Company release](routine-release/README.md) checks the selected account and tool against the
[run and approval](../../routines/company-approval/README.md) that Routines verified.
[Assistant consent](consent/README.md) checks which assistants can use the selected account.
[OAuth checks](oauth/README.md) validate settings and replay a recorded renewal.
[Private verification](verification/README.md) protects the candidate during the account check.
[Approval](approval/README.md) checks the saved reference without forwarding the key.
[Personal key connections](bearer/README.md) stage a submitted key, check access and record or revoke the reference.
[Account choice](choice/README.md) checks membership, grants and account evidence to see whether a selected account is ready.
[Company credentials](company/README.md) read the company opt-in setting recorded by [Company accounts](../accounts/company/README.md) and check saved company account and provider evidence for the caller's access decision.
[Personal preparation](personal-preparation/README.md) declares the types to use when describing a member's tool request, the selected connection and the checks needed before the credential is released.

## How it connects

Server uses the checks during setup, and Agent Gateway attaches the key when a later call is
approved.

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

### Business logic

```mermaid
flowchart TD
  decision{"Are identity and current access both confirmed?"} -->|Yes| yesPath["Try to save key and record reference"]
  decision -->|No| noPath["Leave the previous choice in place"]
```

- The account identity must match before a new key becomes active.
- A failed check leaves the previous connection in place.
- Later calls must match the saved revision and pass separate permission and consent checks.
- Only agents can request runtime tool use through Agent Gateway.

## How to run or test it

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/startup
nice -n 10 npx vitest run --maxWorkers=1 apps/agent-gateway/test/credentials
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/selection/test
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue/installation/startup-mcp.test.ts
```

The [technical guide](README.robot.md) covers account selection, custody, commands and cleanup.
