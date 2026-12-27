# Protocol

[OpenCrane](../../README.md) › [Libraries](../README.md) › Protocol

**Opening your account page**

Member opens Account → **Check the reply's meaning** → Page shows the details

## What this is

When someone opens their account page, an empty group list could mean they have no groups or
that the list is still updating. Protocol gives the website and the server one shared set of
rules for telling these apart. The same approach covers messages about chats, tools, models
and other parts of the product.

## Where it fits

The server checks its account reply before sending it, and the website checks what arrived
before showing it.

```mermaid
flowchart LR
  web["apps/web<br/>browser app"] <-->|exchanges requests and replies| server["apps/server<br/>back end"]
  web -.-> protocol["libs/protocol<br/>public message checks"]
  server -.-> protocol
  models["libs/models<br/>model access and spending"] -.-> protocol
  views["libs/projections<br/>read tables"] -.-> protocol
  protocol -.-> events["libs/events<br/>shared field checks"]
  protocol -.-> agents["protocol/agents<br/>pages, progress and replies"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the reply pass checks?"} -->|Yes| yesPath["Show the account details"]
  decision -->|No| noPath["Report that loading failed"]
```

- A confirmed empty group list means the member currently has no groups, while a missing
  value means the list is still catching up.
- Other account details can still appear while the groups are updating.
- An account reply with an unknown role or an unexpected private field is rejected, and the
  website reports that loading failed.
- Checking a message's contents grants no access, so the server checks permission separately
  before sharing private information.

<details>
<summary>Technical details</summary>

Protocol defines the messages shared by OpenCrane clients and services.
When someone opens Account, for example, the website needs to tell the
difference between having no groups and waiting for the group list to update.
The same rules on both sides give each reply a clear meaning.

[Gateway refusals](gateway/README.md) distinguish a denied request from an upstream error.

[Conversation messages](conversations/README.md) include the
[chat list checks](conversations/main/README.md) and
[composer defaults](conversations/main/src/session-defaults.ts) for assistant sessions.
[List sections](conversations/list/README.md) distinguish archived and recent conversations.
[Transcript names](conversations/transcript/README.md) identify saved changes.
[Side conversations](conversations/children/README.md) cover requests and reviewed choices.
Protocol supports the [business and platform domains](../../docs/architecture/areas.md).
[Connection checks](connection/checks/README.md) cover greetings, errors and event checks.
[Socket messages](connection/socket/README.md) distinguish browser requests from server replies.
[JSON validation](json/README.md) preserves extra fields for the receiving message check.
[Chat messages](chat/README.md) have separate packages for the
[feed](chat/feed/README.md), [changes](chat/changes/README.md),
[participants](chat/participants/README.md), [directory](chat/directory/README.md)
and [context](chat/context/README.md). [Messages about assistants](agents/README.md) include the four
answers people can reopen during setup. [Shared assistants](agents/shared/README.md)
checks the choices for a private session and the replies to a group administrator.
[Memory messages](memory/README.md)
include [save checks](memory/save/README.md) for new facts,
[change checks](memory/changes/README.md) for corrections and removals,
[read checks](memory/reads/README.md) for facts and links Web may show,
and [receipt checks](memory/receipts/README.md) to confirm a change. These
packages run in the caller’s memory. They need no separate service or database.
[Server](../../apps/server/src/onboarding/account.ts) checks its Account reply
before sending it. The [website](../../apps/web/state/account/account.store.ts)
checks what arrived before it displays the result. Both use
[Members](people/members/README.md) for the same fields as the directory.

[Organisation](organisation/README.md) checks what an owner or administrator
can see on the [overview](organisation/overview/README.md).
[Identity sessions](identity/sessions/README.md) checks the sign-in flag,
a suggested display name and the reply to a first-owner claim.
[Ownership](people/ownership/README.md) checks later appointments and
step-downs against the saved event fields. [Member updates](people/updates/README.md)
checks the position and contents of live directory messages. [Desktop viewing](computers/viewing/README.md)
checks a viewing ticket and how long Web may keep showing the picture.
[Groups](people/groups/README.md) checks who belongs to a group and how to
recognise a saved change before all permissions have updated.
[Chat setup](models/chat-default/README.md) checks the default before managed calls start.
[Model access](models/access/README.md) checks who can use a model and how its grants change.
[Provider checks](models/provider-checks/README.md) verify the saved connection and revision.
[Provider replies](models/providers/README.md) explain refusals. [Usage](models/usage/README.md) checks counts.
[Model verification](models/verification/README.md) defines the paid request that tests a connection.
[Model reports](models/README.md) use [spending contracts](models/spending/README.md)
to separate public charges from the private work behind each call.
[Budget contracts](models/budgets/README.md) check saved limits and explain stopped turns.
[Call reviews](models/effects/README.md) check the evidence available for a disputed charge.
[Member access](people/inventory/README.md) checks tool explanations and
the information an administrator sees before removing someone.
[Removal](people/removal/README.md) checks the command sent after that review.
[Website settings](computers/destinations/README.md) check the organisation’s list of public hosts.
[Computer inventory](computers/inventory/README.md) describes the list
an owner or admin can request without opening a desktop.
The [receipt package](record/receipts/README.md) checks the saved position returned to Web.
[Record identifiers](record/ids/README.md) checks references from links, forms and storage.
[Change history](record/history/README.md) checks filters and the public
details a member can see for a recorded action.
[Status](status/README.md) defines the results that a checked reply can show across
account, group and tool screens.
[Register](tools/register/README.md) checks the servers an administrator can see,
their sources, tool counts and the reason for any refusal.
[Tool access](tools/access/README.md) checks who may use a server before
publication and when an admin edits permissions later.
[Publication](tools/publication/README.md) checks that the gateway applied the review.
[Tool approvals](tools/approvals/README.md) describe the review a member sees
and the decision that returns to Server.
[Tool permissions](tools/permissions/README.md) check the personal choice and saved settings.
[Tool requests](tools/requests/README.md) tie a tool call to the signed turn.
[Add-ons](tools/addons/README.md) checks requests for new tools and admin decisions.
[Tools](tools/README.md) covers [installation](tools/installation/README.md)
and the [definitions](tools/definitions/README.md) an admin reviews.
[Call status](tools/call-status/README.md) checks what a participant can see after approval.

The applications handle HTTP and live connections. The server checks access
before sharing private information. [Events](../events/README.md) defines the
separate records kept in the event log and supplies common checks for IDs.

</details>

## What it is responsible for

- Define the fields and possible outcomes of requests, replies and live updates.
- Check [saved progress](agents/progress/README.md) before restoring a survey answer.
- Check the current persona and recognise a confirmed approval.
- Recognise a saved welcome question and a confirmed archive choice.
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
3. **A person returns to the survey.** [Agent setup](../agents/personal/onboarding/README.md)
   selects the current answers. Web checks each field before restoring the form.

## How to run or test it

Run from the repository root. The [Account tests](people/members/test/account.test.ts)
exercise accepted and refused replies without a browser or server.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-people-members
nice -n 10 npx vitest run libs/protocol/people/members/test/account.test.ts libs/protocol/agents/progress/test/progress.test.ts
```

Check a reply while the member's assistant is being prepared and their groups
are still updating. The result has `success` set to `true`.

```ts
import { accountResponseSchema } from '@opencrane/protocol-people-members';

const account = accountResponseSchema.safeParse({
  name: null, email: null, provider: 'Single sign-on',
  role: 'member', groups: null, assistant: 'provisioning', next: 'survey',
});
```

## Where to read more

- [Chat message contracts](README.robot.md) explain the available fields and limits.
- [Survey](agents/survey/README.md) checks each answer and the request to change it.
- [Welcome chat](agents/welcome/README.md) checks requests and saved welcome replies.
- [Welcome setup](agents/onboarding/README.md) names the pages and routes.
- [Persona review](agents/persona/README.md) checks revisions and approvals.
- [Account definitions](people/members/src/members.ts) specify the details a browser may receive.
- [The website settings guide](../../apps/web/src/app/features/account/README.md) explains how members use Account.
