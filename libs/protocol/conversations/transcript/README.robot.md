# Transcript name contract

## Public module

Import `ConversationEvent` from `@opencrane/protocol-conversations-transcript`.
The [mapping](src/conversation-event.ts) identifies the names used by the
transcript and command readers. Other saved records are still valid.
Use a checked row and the original command ID when confirming an operation.

## Event owners

Import names from the four modules below. They have no runtime imports and
do not bring the full event registry into the browser.

- [Conversation](../../../events/conversations/main/src/chat-event-type.ts) covers creation,
  posting, preferences, stop requests and closure.
- [Computer reports](../../../events/conversations/reports/src/computer-report-type.ts)
  supply reply, turn and activity names.
- [Decisions](../../../events/decisions/src/decision-event.ts) supplies the saved decision name.
- [Files](../../../events/files/src/file-event-type.ts) supplies upload, refusal and change names.

## Receipts

A creation and a posted message have different names. A file upload can
supply an attachment before the message referencing the file arrives.
A refused file or an interrupted turn does not confirm a posted message.

## Verification

The [wire examples](test/conversation-event.test.ts) check every saved name.
[Browser transcript examples](../../../../apps/web/state/conversations/turns/chat-state.spec.ts)
exercise the display logic with saved rows.
