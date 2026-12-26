# Personal tool account consent

## What this is

Check which assistants a member lets use a personal tool account.
A member can connect an account and still withhold it from every assistant.

## Where it fits

[Server](../../../../apps/server/src/integrations/personal/README.md) shows the saved
choice to its owner. [Tool offers](../../offers/README.md) checks that choice when
preparing a turn. [Models](../../../models/main/src/credential-release.ts) checks
again before releasing a credential for a call through Agent Gateway.

```mermaid
flowchart LR
  server["Server"] -->|read the saved list| consent["Assistant consent"]
  offers["Tool offers"] -->|may this assistant see the tool?| consent
  release["Credential release"] -->|may this assistant still use it?| consent
  consent -->|first creation for an older choice| store["Event Store"]
```

## What it is responsible for

- Preserve the member's list when Server displays the selected account.
- Check the exact assistant ID when the member has saved a list.
- For older choices without a list, check who owned the personal assistant
  when it was created.

The caller still checks membership, grants, the tool review and the selected
account revision. This code never receives a key or connects to the MCP.

## Processes it handles

**A member withdraws access.** An empty list allows no assistant. The next
offer and the final release use the same rule.

**A member returns with an older selection.** Only the owner's own personal
assistant qualifies. Missing or invalid creation records cannot prove ownership.

## How to run or test it

An empty list prevents every assistant from using the account, even if older
creation records show who owns it.

```ts
import { assistantMayUsePersonalKey } from '@opencrane/tools-credentials-consent';

const choice = { userId: 'member', allowedAssistantIds: [] };
const permitted = assistantMayUsePersonalKey(choice, 'assistant', []);
```

Run the [Server consent test](../../../../apps/server/test/connections/credentials/personal-key-consent.test.ts)
with the [test services](../../../../apps/server/README.md) available.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/consent
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/credentials/personal-key-consent.test.ts
```

## Where to read more

See [Tool credentials](../README.md), the [source guide](src/README.md), [selection rules](README.robot.md)
and [personal key settings](../personal/README.md).
