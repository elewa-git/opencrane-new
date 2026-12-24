# Protocol

## What this is

Shared message shapes for the OpenCrane browser app and back end.
Use the checks from `@opencrane/protocol` before relying on a reply.
[Tool approvals](../tools/approvals/src/approvals.ts) cover the card, a person's decision and the saved reply.
A cancelled card can show a [reason](../../events/tools/approvals/README.md).
[Call status](../tools/call-status/README.md) describes the saved attempts for one call.
[Memory commands](src/memory/README.md) check the scope, fact ids and text for Web and Server.
[Memory reads](../memory/reads/README.md) cover the facts and links a member may see.
[Memory receipts](../memory/receipts/README.md) check the result of each change.
[Desktop viewing](../computers/viewing/README.md) defines the ticket that opens a view and
the short period for which Web may keep showing the picture.

## Where it fits

[Web](../../../apps/web/README.md) and [Server](../../../apps/server/README.md)
use this [Protocol](../README.md) package in memory. [Conversation checks](../conversations/main/README.md)
read chat rows. This package checks the welcome entry and page cursor.
The [public entry point](src/index.ts) also includes [Onboarding](../agents/onboarding/README.md)
checks for entry and persona. Web reads [Survey](../agents/survey/README.md) and
[Welcome](../agents/welcome/README.md) answers directly. Server controls access to the records.

```mermaid
flowchart LR
  web["apps/web<br/>browser app"] -.-> protocol["libs/protocol/main<br/>public message checks"]
  server["apps/server<br/>HTTP and live replies"] -.-> protocol
  changes["libs/memory/changes<br/>fact commands"] -.-> protocol
  projections["libs/projections<br/>read tables"] -.-> protocol
  protocol -.-> answers["libs/protocol/agents/onboarding<br/>welcome checks"]
  protocol -.-> json["JSON fields<br/>preserve extra details"]
  protocol -.-> events["libs/events<br/>record IDs, fields and cancellation reasons"]
```

## What it is responsible for

- Define shared reply shapes. Browser callers check
  [record identifiers](../record/ids/README.md) directly before making a request.
- Check invitation replies after [Identity](../identity/sessions/README.md)
  confirms the format of the sign-in reply.
- Check the [removal command](src/member-removal.types.ts) against the fields
  from a [departure review](../people/inventory/README.md).
- Use [saved receipts](../record/receipts/src/append-receipt.ts) to check a message or permission change.
  Uploads and screenshots must also identify the saved file.
- Check the [provider command](../models/chat-default/README.md) for the reviewed revision
  and both saved positions before an administrator starts managed calls.
- Name why a chat default choice was refused so the browser can show what to do.
- Distinguish a trial from a tested plan. Include the chosen offer’s ID, the model for
  each payer and any current personal usage reading.
- Choose the [default chat mode](src/session-defaults.ts) for a personal or shared assistant.
- Check the optional close permission in authorised conversation list rows.
- Check the safe assistant service readiness field on chat history and live updates.
- Check the list of shared assistants and the outcome of creating one for a group.
  [Groups](../people/groups/README.md) checks the directory used to select the payer.
- Check policy replies once [Tools](../tools/installation/README.md)
  has checked the registration and the first tool list.
- Distinguish [saved grants](../../events/grants/README.md) from pending access changes.
- Check that the gateway has acknowledged the exact published settings.
- Check values and keep only the fields each message permits.
- Keep saved results separate from current state and access decisions.

## Processes it handles

The server returns a reply and the browser checks it against the same shape.
Chat tool results use a separate display shape that excludes private adapter details.
Completed private reply notifications carry existing chat text fields without a saved cursor.
Both notifications are accepted by the socket message schema. Browsers deliver them
without retaining them in their recent-message cache.
A separate clearance carries only the matching chat, turn, thread and input identities.
An effect detail can include an original resolution receipt, with integer euro cents.
Older replies without that field still work. Parsing a receipt grants no access.

### Account

The browser checks the signed-in person's name, verified email, sign-in service,
role and groups. It can show the other account details while groups are updating.
An assistant assignment does not promise that a chat can start.
The reply can direct the person to the welcome survey or to their saved persona.
When the person reopens the survey, the browser can reuse a saved name. If
the answer has the wrong step number, the browser leaves that name out.

### Member changes

The directory can wait for a new member's access to take effect. The
[member page](../../../apps/web/src/app/features/people/members/README.md)
checks whether a role change or a removal conflicts with a newer decision.
A recorded removal confirms when access ended. The browser can show that
result while it waits to learn whether the other records are up to date.
[Ownership](../people/ownership/README.md) checks changes to the list of owners.

### Chat and tools

When a tool changes, [Tools](../tools/definitions/README.md) checks its saved definition
before [Web compares the input fields](../../../apps/web/state/tools/comparison/tool-changes.ts).
A field can contain a rule or a simple yes or no. A missing field means something
different from a rule that refuses every value.

The [socket check](src/messages.ts) keeps the original event for
[Events](../../events/main/README.md) to validate. Chat and model lists can also
carry [extra JSON fields](../json/README.md) from a newer server.

A member can [choose](../tools/permissions/README.md) Allow, Ask or Block for a tool.
Server gets the member from the session and the tool server from the request path.
A member can also [request an add-on](src/addon-requests.ts). The reply says
whether the change was saved and omits private failure details.
Chat context can include a personal assistant and the member’s own monthly budget.
Replies identify missing setup, permitted assistants, available tool choices and account
status without disclosing credentials. Activity messages use fixed labels, with a neutral
fallback for older records. The browser can also show a completed welcome and saved files.

### Change history and approvals

[History](../record/history/README.md) can identify the affected person,
a saved operation and which readers have applied it. A parent chat link requires read access. A personal memory link requires an owner check.
Refusals omit private computer and turn details. An approval can show when takeover ended
it. A recorded tool reply gives no permission to repeat the action. Retry status includes
the attempts and their dates without disclosing tool arguments or results.

### Spending and saved outcomes

[Spending pages](../models/spending/README.md) list charges and their history.
[Call reviews](../models/effects/README.md) check evidence and saved decisions.
[Budget replies](../models/budgets/README.md) confirm saved limits. After a
[refused choice](README.robot.md#account-links-and-spending), an admin can pick another
group or assistant without losing the draft. A lost reply leaves the result uncertain.

[History](../record/history/README.md) can show who resolved a charge,
when they decided and what amount they recorded.
The current charge and any remaining hold have their own observation time. Amounts use
integer euro cents. A missing amount differs from zero. A recorded resolution can remain
pending while a hold remains, and a root allowance by itself records no charge.

## How to run or test it

Run `nice -n 10 npm run typecheck -w libs/protocol/main` from the repository root.
Run `nice -n 10 npx vitest run libs/protocol/main/test/messages.test.ts` for the
[socket tests](test/messages.test.ts). The first greeting needs some text.

```ts
import { helloMessageSchema } from '@opencrane/protocol';

const message = helloMessageSchema.parse({ type: 'hello', text: 'Hello' });
```

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [Package contracts](README.robot.md) lists message fields and supported values.
- [The domain map](../../../docs/architecture/areas.md) explains which code makes each decision.
