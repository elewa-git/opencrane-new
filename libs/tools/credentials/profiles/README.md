# Personal tool profiles

## What this is

Match personal tool accounts and confirm conditional profile changes.
Record the credential reference only while the member and tool registration
still pass their checks. A saved profile can still need verification.

## Where it fits

[Models](../../../models/main/src/bearer-connections.ts) stages a credential
through [Secrets](../../../secrets/README.md) before it asks to save the profile.
[Accounts](../../accounts/README.md) reads the same identity when showing
the member their choices. The checks run inside each caller. They never contact
a provider or accept a key.

```mermaid
flowchart LR
  save["Save a profile"] -->|submits a change| write["Check and append"]
  write -->|confirms access| access["Membership and grants"]
  write -->|appends once| log["Event Store"]
  write -->|matches the saved result| identity["Account identity"]
  read["Show a saved profile"] -->|reads the verified account| identity
  call["Check a tool call"] -->|checks the selected account| identity
```

## What it is responsible for

- Compare the provider and subject of two verified accounts.
- Match a selected profile to the member, server and connection that saved it.
- Check current membership, an administrator's block and the server revision.
- Return a receipt only for the exact requested change.

The caller checks the selection revision, tool policy, scopes and assistant
consent separately. Saving a profile grants no permission to use it.

## Processes it handles

**A member replaces a key.** A different verified account cannot silently
inherit the previous choice. A key without a verified account can be saved,
but this alone does not let an assistant use it.

**A reply is lost.** When the caller finds the original event, compare its
identity and content with the attempted change. Return its receipt only after
rechecking the member and any administrative block.

## How to run or test it

Compare the provider and subject together. Matching the subject alone would
confuse two accounts on different services.

```ts
import { sameAccountIdentity } from '@opencrane/tools-credentials-profiles/account';

const saved = { issuer: 'https://first.example', subject: 'member' };
const replacement = { issuer: 'https://second.example', subject: 'member' };
const matches = sameAccountIdentity(saved, replacement);
```

Use the [Models test services](../../../models/main/README.robot.md#run-and-test) and run

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/profiles
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/profiles/test
nice -n 10 npx vitest run --maxWorkers=1 libs/models/main/test/bearer-connections.test.ts
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/selection/test/personal-account.test.ts
```

## Where to read more

See [Tool credentials](../README.md), [source files](src/README.md),
[write conditions](README.robot.md) and [assistant consent](../consent/README.md).
