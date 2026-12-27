# Credential release checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Credential release checks

**Using a connected account in a tool call**

Member approves the tool call → **Match the credential to that approval** → Check live access and deliver

## What this is

A member might approve a tool call and then replace the key behind it. Before the tool
receives a credential, these checks compare it with the original decision, account and
profile. A mismatch stops the request.

## Where it fits

The [credential broker](../broker/README.md) asks for this evidence, checks live access and then
confirms the release. Agent Gateway is the only app that sends the request.

These [tool credential checks](../README.md) run in the caller's process.
The [evidence reader](src/credential-release.ts) loads the decision, selection and profile
in the silo, and records the receipt. It has no access to the key. [Agent Gateway](../../../../apps/agent-gateway/README.md)
owns delivery and [Secrets](../../../secrets/README.md) owns storage.
The [tool call contract](../../../events/tools/calls/README.md) tells this check
which start belongs to the approved request.

```mermaid
flowchart LR
  request["Tool dispatch"] -->|approved call| reader["Release evidence"]
  reader -->|decision and expiry| decision["Decision check"]
  decision -.-> calls["Tool call identifiers"]
  reader -->|choice and profile| account["Account check"]
  reader -->|after live permission checks| audit["Release receipt"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do the decision and account match?"} -->|Yes| yesPath["Continue to the live access check"]
  decision -->|No| noPath["Stop the request"]
```

- An expired release, or a decision recorded for another request, is refused.
- A company account needs its own matching approval.
- A personal account must match the member's current choice, the saved profile version and
  the reviewed address.
- The account and its granted scopes must equal the values tied to the release.
- A match still needs a live access check and a fresh receipt, and recovering an old receipt
  cannot send the key again.

## What it is responsible for

- Refuse an expired release or a decision recorded for another request.
- Require the matching approval for a company account.
- Check the member’s selected profile, its generation and the reviewed endpoint.
- Compare the account and granted scopes with the values bound to the release.
- Record one receipt for a release, and recover that receipt after a lost reply.

## Processes it handles

The caller first checks the lifetime and supplies the original decision.
For a personal account, it supplies the member’s current choice and profile.
A mismatch stops the request. A successful comparison still requires a live
access check and a fresh receipt before the credential can leave the silo.
Recovering a receipt cannot send a key again.

## How to run or test it

Collect the evidence for one saved decision before checking live access.

```ts
import { credentialReleaseEvidence } from '@opencrane/tools-credentials-release';

const evidence = await credentialReleaseEvidence(store, silo, decisionId, release);
```

Run the package check from the repository root. The
[Models tests](../../../../tests/integration/models/README.robot.md) exercise the checks
with saved decisions, account changes and retries using PostgreSQL and NATS.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/release
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/broker/test/credential-broker.test.ts
```

## Where to read more

- [Source guide](src/README.md) shows how to choose a check.
- [Caller obligations](README.robot.md) explains when a comparison is valid.
- [Personal account selection](../selection/README.md) checks the original choice.
