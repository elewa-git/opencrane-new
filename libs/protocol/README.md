# Protocol

## What this is

Protocol defines the messages the website and the server exchange.
When someone opens Account, for example, the website needs to tell the
difference between having no groups and waiting for the group list to update.
The same rules on both sides give each reply a clear meaning.

## Where it fits

Protocol supports the [business and platform domains](../../docs/architecture/areas.md).
The [main package](main/README.md) provides checks that run in memory.
[Server](../../apps/server/src/onboarding/account.ts) checks its Account reply
before sending it. The [website](../../apps/web/src/app/settings/account-screen.ts)
checks what arrived before it displays the result.

The applications handle HTTP and live connections. The server checks access
before sharing private information. [Events](../events/README.md) defines the
separate records kept in the event log and supplies common checks for IDs.

```mermaid
flowchart LR
  web["apps/web<br/>browser app"] <-->|exchanges requests and replies| server["apps/server<br/>back end"]
  web -.-> protocol["libs/protocol<br/>public message checks"]
  server -.-> protocol
  models["libs/models<br/>model access and spending"] -.-> protocol
  views["libs/projections<br/>read tables"] -.-> protocol
  protocol -.-> events["libs/events<br/>shared field checks"]
```

## What it is responsible for

- Define the fields and possible outcomes of requests, replies and live updates.
- Distinguish a value that is missing or still updating from a confirmed empty result.
- Check that a saved result contains the details a caller needs to recognise it.
- Reject unexpected private fields in replies such as the Account details.

## Processes it handles

1. **A member opens Account.** A group list of `null` means the worker is
   catching up. An empty list means the member currently has no groups.
   The website can display the other account details in either case.
2. **An unexpected reply arrives.** The Account check rejects an unknown role
   or an extra private member ID. The website reports that loading failed
   and leaves the unchecked data off the screen.

## How to run or test it

Run from the repository root. The [Account tests](main/test/account.test.ts)
exercise accepted and refused replies without a browser or server.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol
nice -n 10 npx vitest run libs/protocol/main/test/account.test.ts
```

Check a reply while the member's assistant is being prepared and their groups
are still updating. The result has `success` set to `true`.

```ts
import { accountResponseSchema } from '@opencrane/protocol';

const account = accountResponseSchema.safeParse({
  name: null, email: null, provider: 'Single sign-on',
  role: 'member', groups: null, assistant: 'provisioning', next: 'survey',
});
```

## Where to read more

- [Message contracts](main/README.robot.md) explain the available fields and limits.
- [Account definitions](main/src/members.ts) specify the details a browser may receive.
- [The website settings guide](../../apps/web/src/app/settings/README.md) explains how members use Account.
