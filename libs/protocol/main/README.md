# Protocol

## What this is

Shared message shapes for the OpenCrane browser app and back end.
Import the check for the message you receive. For example, use
`@opencrane/protocol-connection-socket` to check a WebSocket frame and
`@opencrane/protocol/chat` to check chat history. The
[public paths](README.robot.md#public-contract-and-usage) lead directly to each definition.

## Where it fits

[Tool approvals](../tools/approvals/src/approvals.ts) cover the card, a person's decision and the saved reply.
A cancelled card can show a [reason](../../events/tools/approvals/README.md).
[Call status](../tools/call-status/README.md) describes the saved attempts for one call.
[Memory commands](../memory/README.md) check the scope, fact ids and text for Web and Server.
[Memory reads](../memory/reads/README.md) cover the facts and links a member may see.
[Memory receipts](../memory/receipts/README.md) check the result of each change.
[Desktop viewing](../computers/viewing/README.md) defines the ticket that opens a view and
the short period for which Web may keep showing the picture.

[Status](../status/README.md) names the states a service can send for a checked result.
[Register](../tools/register/README.md) checks the server list. The personal tools reply
uses the same name check.
[Tool access](../tools/access/README.md) covers who can use a tool server.

[Web](../../../apps/web/README.md) and [Server](../../../apps/server/README.md)
use this [Protocol](../README.md) package in memory. [Conversation checks](../conversations/main/README.md)
read chat rows. [Membership](../../events/people/membership/README.md) supplies the role check
used by chat. [Organisation](../organisation/overview/README.md) checks the menu. Web uses [assistant messages](../agents/README.md)
directly. Server controls access to the records.

```mermaid
flowchart LR
  web["apps/web<br/>browser app"] -.-> protocol["libs/protocol/main<br/>public message checks"]
  server["apps/server<br/>HTTP and live replies"] -.-> protocol
  projections["libs/projections<br/>read tables"] -.-> protocol
  protocol -.->|explain a blocked personal chat| welcome["Welcome refusal"]
  protocol -.-> json["JSON fields<br/>preserve extra details"]
  protocol -.-> events["libs/events<br/>record IDs, roles and cancellation reasons"]
```

## What it is responsible for

- Define shared reply shapes. Browser callers check
  [record identifiers](../record/ids/README.md) directly before making a request.
- Use [saved receipts](../record/receipts/src/append-receipt.ts) to check a message or permission change.
  Uploads and screenshots must also identify the saved file.
- Check the [provider command](../models/chat-default/README.md) for the reviewed revision
  and both saved positions before an administrator starts managed calls.
- Name why a chat default choice was refused so the browser can show what to do.
- Distinguish a trial from a tested plan. Include the chosen offer’s ID, the model for
  each payer and any current personal usage reading.
- Check the [welcome refusal](../agents/welcome/src/commands.types.ts) before Web sends the
  member back to an unfinished welcome.
- Use [conversation defaults](../conversations/main/src/session-defaults.ts) for the initial chat mode.
- Check the optional close permission in authorised conversation list rows.
- Check the safe assistant service readiness field on chat history and live updates.
- Check the list of shared assistants and the outcome of creating one for a group.
  [Groups](../people/groups/README.md) checks the directory used to select the payer.
- Check policy replies once [Tools](../tools/installation/README.md)
  has checked the registration and the first tool list.
- Distinguish [saved grants](../../events/grants/README.md) from pending access changes.
- Supply the saved policy for [publication checks](../tools/publication/README.md).
- Check values and keep only the fields each message permits.
- Keep saved results separate from current state and access decisions.

## Processes it handles

The server returns a reply and the browser checks it against the same shape.
Chat tool results use a separate display shape that excludes private adapter details.
[Private replies](src/chat.ts) carry existing chat text fields without a saved cursor.
Web checks that the server has identified the same turn before clearing a reply.
Both notifications are accepted by the socket message schema. Browsers deliver them
without retaining them in their recent-message cache.
A separate clearance carries only the matching chat, turn, thread and input identities.
An effect detail can include an original resolution receipt, with integer euro cents.
Older replies without that field still work. Parsing a receipt grants no access.

### Chat and tools

When a tool changes, [Tools](../tools/definitions/README.md) checks its saved definition
before [Web compares the input fields](../../../apps/web/state/tools/comparison/tool-changes.ts).
A field can contain a rule or a simple yes or no. A missing field means something
different from a rule that refuses every value.

The [socket check](../connection/checks/README.md) keeps the original event for
[Events](../../events/main/README.md) to validate. Chat and model lists can also
carry [extra JSON fields](../json/README.md) from a newer server.

A member can [choose](../tools/permissions/README.md) Allow, Ask or Block for a tool.
Server gets the member from the session and the tool server from the request path.
A member can also [request an add-on](../tools/addons/README.md). Web and Server share the paths
for a member’s requests and the administrator’s review queue. The reply says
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
Run `nice -n 10 npx vitest run libs/protocol/main/test/chat-mode.test.ts` for the
[chat tests](test/chat-mode.test.ts). A chat context can represent a member
who has no assigned assistant.

```ts
import { chatContextSchema } from '@opencrane/protocol/chat';

const context = chatContextSchema.parse({ memberId: 'alice', assistantId: null });
```

## Where to read more

This package contains only the chat contracts in [`chat.ts`](src/chat.ts) and six chat tests.
These related contracts are in sibling packages:

- [Tool policy](../tools/policy/src/integrations.ts) and its [tests](../tools/policy/test/tool-policy-reply.test.ts).
- [Server facts](../tools/facts/src/integration-facts.ts) and their [tests](../tools/facts/test/integration-facts.test.ts).
- [Hosted admission](../tools/hosted/src/admission.ts).
- [Personal tools](../tools/personal/src/personal-connections.ts).
- [ChatGPT](../models/chatgpt/src/chatgpt.ts).

The guides below give more detail.

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [Package contracts](README.robot.md) lists message fields and supported values.
- [The domain map](../../../docs/architecture/areas.md) explains which code makes each decision.
