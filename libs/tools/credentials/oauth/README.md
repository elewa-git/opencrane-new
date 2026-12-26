# OAuth checks for tool accounts

## What this is

Check operator settings, published permissions and token renewals for tool accounts.
A member who signs in to a tool expects the assistant to use the same service
and account that the member approved.

## Where it fits

[Accounts](../../accounts/README.md) handles browser sign-in, contact with the
provider and changes to the secret store. [Models](../../../models/main/README.md)
checks the selected account before a tool call. Both use the same rules for
settings and renewal. [Server](../../../../apps/server/src/integrations/profiles/README.md)
uses the settings check when a member disconnects a profile.
[Profile history](../history/README.md) checks which exchange saved the account.

```mermaid
flowchart LR
  server["Server"] -->|checks settings| oauth["OAuth checks"]
  accounts["Tool accounts"] -->|checks renewal and sign-in| oauth
  models["Models"] -->|checks account policy| oauth
  history["Profile history"] -->|checks the saved confirmation| oauth
  oauth -->|compares publication| review["Reviewed tool catalogue"]
  oauth -->|matches account changes| events["Connection events"]
  oauth -->|checks tool names| requests["Tool request contract"]
```

## What it is responsible for

- Check public operator settings and identify the exact configuration used for sign-in.
  Use the same [scope limits](../../../events/connections/main/src/identifiers.ts)
  as the saved account and the [tool name format](../../../protocol/tools/requests/README.md)
  when reading a list of required permissions.
- Decide whether a published tool review still covers an existing account.
- Recognise a saved token replacement by matching its attempt, claim and result.

The checks read the records supplied by their callers. They open no connection,
handle no tokens and write no events.

## Processes it handles

**A tool recovers after an outage.** A personal account can keep its previous
consent if the original publication is current. A new review requires matching
settings. Company accounts require the same policy revision.

**A token is renewed.** The account worker checks when renewal is due. During
replay the reader checks the recorded replacement against the previous account
and the original operation. It never contacts the provider.

## How to run or test it

Check the public settings before comparing them with the saved account.

```ts
import {
  oauthConfigurationDigest, oauthConfigurationSchema,
} from '@opencrane/tools-credentials-oauth/configuration';

const settings = oauthConfigurationSchema.parse(operatorSettings);
const digest = oauthConfigurationDigest(settings);
```

Use the [Models test services](../../../models/main/README.robot.md#run-and-test)
and run these commands from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/oauth
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/oauth/test
nice -n 10 npx vitest run --maxWorkers=1 libs/models/main/test/oauth-selection.test.ts
```

## Where to read more

See [Tool credentials](../README.md), the [source guide](src/README.md),
the [contracts](README.robot.md) and the [account worker](../../accounts/src/oauth/README.md).
