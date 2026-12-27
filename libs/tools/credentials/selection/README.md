# Personal account selection

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Personal account selection

**Using a connected account in a tool call**

Member chooses an account → **Check the choice still holds** → Check access and assistant consent

## What this is

A member chooses which personal account a tool should use, and that account may change
later. A renewed sign-in can still belong to the same account, while a new key may belong to
someone else. These checks decide whether the original choice still stands.

## Where it fits

The accounts service asks when the member makes a choice, and the credential broker asks
again when an agent wants to use it.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is it still the chosen account?"} -->|Yes| yesPath["Continue to access and consent checks"]
  decision -->|No| noPath["Prevent use of that choice"]
```

- The current account and connection must match the profile version the member first chose.
- A replacement key for a different account cannot inherit the choice.
- Personal keys need the reviewed identity tool, while OAuth sign-ins must match the
  operator's settings and required scopes.
- A blocked tool or missing scope prevents use, and the refusal message hides account
  details.
- A match grants no permission, so the caller still checks access and consent.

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
nice -n 10 npx vitest run tests/integration/models/account-selection/test/oauth-selection.test.ts
```

## Where to read more

- [Source](src/README.md) describes the two ways a member can connect.
- [Tests](test/README.md) show which changes invalidate a saved choice.
- [Callers and results](README.robot.md) lists the imports and refusal conditions.
- [Consent](../consent/README.md) checks the assistant separately.
