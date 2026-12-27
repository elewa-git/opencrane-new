# Personal account selection

## What this is

Check whether the selected personal account still matches the saved profile
and tool review. A renewed token may still represent the account the member
chose. A replacement key for a different account cannot inherit the choice.

## Where it fits

[Accounts](../../accounts/README.md) and the
[credential broker](../../../models/main/src/credential-broker.ts) need the
same answer when the member makes a choice and when an agent asks to use it.
The [credential checks](../README.md) use the ordered events and OAuth settings
that the caller supplies.
The checks run in memory. They neither fetch a secret nor contact a tool server.

```mermaid
flowchart LR
  selection["Member selection"] -->|check the chosen revision| checks["Personal account checks"]
  broker["Credential broker"] -->|check again before use| checks
  checks -->|compare generations| history["Personal tool history"]
  checks -->|check identity and tool| review["Tool review"]
  checks -->|verify issuer and scopes| oauth["OAuth settings"]
```

## What it is responsible for

- Match the current account and connection to the original profile revision.
- Require the reviewed identity tool for a personal key.
- Give Approver and Gateway one refusal message that hides the account details.
- Compare OAuth scopes and operator settings when the member signed in with OAuth.

The caller still checks current access and assistant consent. A matching profile
does not grant permission to send a credential.

## Processes it handles

When a member chooses a profile, the caller supplies the saved revision.
When an agent later requests a tool, the caller also supplies the tool name.
A changed identity, a blocked tool or a missing scope prevents use of that choice.

## How to run or test it

Pass the profile history and the server history separately. For a particular
tool, include its name so the check also covers the required scopes.

```ts
import { selectedPersonalAccount } from '@opencrane/tools-credentials-selection/personal';

const account = await selectedPersonalAccount(profileRows, serverRows, choice, loadSettings, toolName);
```

Run the account checks at the repository root. The first suite uses saved
events in memory. The second uses the [local test services](../../../models/main/README.robot.md#run-and-test).

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-credentials-selection
nice -n 10 npx vitest run libs/tools/credentials/selection/test
nice -n 10 npx vitest run libs/models/main/test/oauth-selection.test.ts
```

## Where to read more

- [Source](src/README.md) describes the two ways a member can connect.
- [Tests](test/README.md) show which changes invalidate a saved choice.
- [Callers and results](README.robot.md) lists the imports and refusal conditions.
- [Consent](../consent/README.md) checks the assistant separately.
