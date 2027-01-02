# Personal tool connections protocol

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Personal tool connections protocol

Choose a tool → **Check the connection details** → Use the approved account

A member may need to add a key, sign in to a provider or choose which account a tool uses. My tools and Server must agree on each choice and reply, including when a browser reply is lost. This package gives them the shared contracts for that work.

## What this is

This is a TypeScript library of Zod schemas, types and shared values for personal tool connections. It covers tool status, account profiles, keys, provider consent, assistant choices and revocation.

## Where it fits

My tools and Server import these contracts to check the data they handle. A caller gets a checked value it can use, or a validation error.

```mermaid
flowchart LR
  Tools[My tools]
  Server[Server]
  Package["@opencrane/protocol-tools-personal"]
  Zod[zod]
  Fields["@opencrane/events-fields/ids"]
  Register["@opencrane/protocol-tools-register"]
  Identifiers["@opencrane/events-connections/identifiers"]
  Profiles["@opencrane/events-connections/profiles"]
  Tools -.->|imports| Package
  Server -.->|imports| Package
  Package -.->|imports| Zod
  Package -.->|imports| Fields
  Package -.->|imports| Register
  Package -.->|imports| Identifiers
  Package -.->|imports| Profiles
  Tools -->|connection choices| Server
  Server -->|status and receipts| Tools
```

### Business logic

- A tool can be ready, need an account or be unavailable.
- Missing setup can be reported only for an unavailable tool.
- A member can select a personal profile, select a company profile or clear the choice.
- A list of allowed assistants can accompany a personal profile choice.
- Account identifiers are returned only for a confirmed provider sign-in.

```mermaid
flowchart TD
  Choice{What did the member choose?}
  Choice -->|personal profile| Personal[Require profile ID and revision]
  Personal --> Assistants[Accept an optional list of up to 100 assistants]
  Choice -->|company profile| Company[Require profile ID, revision and company owner]
  Choice -->|clear| Clear[Require the connection and change details only]
```

## What it is responsible for

- The fields and limits for personal connection messages
- The status values and reasons shared by callers
- The data kept in the browser while a change is pending
- The ten-minute lifetime shared by the sign-in cookie and browser attempt

These are contracts. Callers make live requests, enforce permission and store accounts or keys.

## Processes it handles

1. **Show tools and accounts.** Check tool status, connection settings and saved profiles.
2. **Add or rotate a key.** Check the key format and expected revision, then check the receipt.
3. **Ask for provider consent.** Check the consent link, permissions and final outcome.
4. **Choose an account.** Check a personal, company or clear selection.
5. **Choose assistants.** Check the available assistants and the recorded change.
6. **Revoke a connection.** Check the receipt and the details needed to recover a lost reply.

```ts
import { MyToolStatus, myToolsSchema } from '@opencrane/protocol-tools-personal'

export function toolsNeedingAccounts(reply: unknown) {
  const { rows } = myToolsSchema.parse(reply)
  return rows.filter(row => row.status === MyToolStatus.NeedsAccount)
}
```

## How to run or test it

This library has no process to start. Check its types from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-personal
```

The [test guide](test/README.md) describes the behaviour covered by tests.

## Where to read more

- [Technical guide](README.robot.md) for exact fields and limits
- [Source guide](src/README.md) for the layout of the code
