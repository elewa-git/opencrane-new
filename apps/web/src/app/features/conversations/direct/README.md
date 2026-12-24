# Direct and group chat

Open `/workspace/direct` to talk with a colleague or a group. Choose who
can see the first message, review the list and send it. Sending creates
the conversation. Saved means Server recorded the message. It does not
confirm delivery to another person.

## What it is responsible for

Show the selected chat and keep its draft when the member switches away.
Ask for a full review before sending to more than three recipients.
The creator can add or remove people and stays in the group. Other
participants can leave. Changing a company group does not edit an existing
chat's participant list.

Colleague search includes later result pages. Choosing a company group reads its current
members for recipient review. If membership changes before the first send, the person
must choose the group again and review its members. A group message shows its saved
author, using a colleague name when the current colleague list supplies one.
Participant lists mark colleagues who have left the company as removed.
When a closed group has a participant without a current name, the list says
“Former colleague” and offers no participant changes.
Phones show the participant list with a Back button.

The first send keeps recovery information on screen until its result is known.
A lost reply keeps its original request reference for a status check. Workspace links
stay on the page while the request is unresolved. The same applies to participant
changes and archiving. Recent, Archived, Back and chat selection stay blocked until
the original change can be checked.

A closed live connection cancels an outstanding message read. Reconnecting reads saved
messages again before resuming updates from their last position, then refreshes the
current participants. If saved messages are still being applied, the page briefly retries
the read. Each live connection subscribes once, meaning it asks for that conversation's
updates once. Refreshing after a send keeps that subscription. A busy-server closure
also allows reconnection.

Typing `@agent` sends ordinary text. A person can ask a shared assistant
to work on their own saved group message. The review shows the paying
group and initially includes people who could read the source message.

## Main files

- [The component](direct-chat.component.ts) handles focus and scrolling.
  [The template](direct-chat.component.html) shows conversations, messages,
  the participant panel and the group review.
- [Display helpers](presentation/direct-chat-display.ts) format names and times and
  announce incoming messages. [Address helpers](presentation/direct-chat-address.ts)
  open saved links and update the address when the member selects a chat.
- [The page store](../../../../../state/conversations/direct/README.md)
  keeps requests, drafts and live updates together for one visit.
  [Server](../../../../../../server/src/chat/README.md) checks membership
  before accepting a message.

## How it connects

[The app](../../../navigation/app-page.component.ts) opens this screen for human chats.
[The picker](../recipients/README.md) returns the reviewed recipients. The
[conversation controls](../elements/README.md) supply the message box and close
dialog. [The connection service](../../../../../state/connection/README.md)
delivers updates to the current chat. Only saved messages from the current
join remain visible if a person leaves and rejoins. A newer live message
stays visible when an earlier read finishes for the same join. Losing access clears
protected content and moves focus to the notice.

## How to run or test it

The main conversation suites share a [fixture](../../../../../test/support/conversations/direct/direct-chat-fixture.ts)
that starts afresh for each scenario. The [page tests](direct-chat.component.spec.ts) cover sending,
recovery and saved links. The [participant tests](checks/direct-chat-participants.spec.ts) cover joining
and leaving. [Draft and connection tests](checks/direct-chat-recovery.spec.ts) cover interrupted
reads and reconnects. [Assistant reviews](direct-chat-child-review.spec.ts) cover the
audience and payer. The [visit tests](checks/direct-chat-lifetime.spec.ts) hold replies past
a switch of chat or a sign-out.

Run the screen and state tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/direct/**/*.spec.ts'
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/conversations/direct/**/*.spec.ts'
```
