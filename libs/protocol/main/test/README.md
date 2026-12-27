# Browser message tests

These tests catch mismatches between messages the server sends and messages the browser accepts.

## What it is responsible for

Check required fields, reject malformed messages and keep older saved replies readable when
optional fields appear.

## Main files

Only six chat tests remain in this folder. Tests for the other contracts are in sibling packages,
linked below.

- [Socket messages](../../connection/socket/test/messages.test.ts) check the request and reply lists,
  including [member updates](../../people/updates/README.md) in both directions.
  [Connection checks](../../connection/checks/test/README.md) cover individual greetings and event checks.
- [Message fields](../../connection/checks/test/message-fields.test.ts) check extra JSON fields from newer servers.
  The socket must keep every event key for the registry to check.
- [Add-on requests](../../tools/addons/test/addon-requests.test.ts) check trimmed text and reject
  internal details in a reply.
- [File receipts](../../record/receipts/test/file-upload-receipt.test.ts) check the saved position and
  file id before the browser can confirm a save.
- [Child review](../../conversations/children/test/child-review.test.ts) checks that the reply includes the
  approved amount and distinguishes changed access from another conflict.
- [`tool-policy-reply.test.ts`](../../tools/policy/test/tool-policy-reply.test.ts) checks saved policy replies,
  receipt positions and tool modes.
- [`integration-facts.test.ts`](../../tools/facts/test/integration-facts.test.ts) checks grant states, saved
  memberships and the recipient choices shared with the model editor.
- [Tool publication](../../tools/publication/test/README.md) checks receipt fields and publication intent.
- [`personal-key.test.ts`](../../tools/personal/test/personal-key.test.ts) checks key receipts and saved consent details.
- [`key-assistants.test.ts`](../../tools/personal/test/key-assistants.test.ts) checks assistant lists and selection receipts.
- [`personal-profiles.test.ts`](../../tools/personal/test/personal-profiles.test.ts) checks account lists and revocation results.
- [Chat default tests](../../models/chat-default/test/README.md) check the reviewed positions before managed calls start.
- [Model usage](../../models/usage/test/README.md) checks assistant rows and binding names.
- [Provider refusals](../../models/providers/test/README.md) distinguish missing prices from denied choices.
- [Tool access tests](../../tools/access/test/README.md) check audience limits and permission receipts.
- [Shared assistant tests](../../agents/shared/test/README.md) check choices and results.
- [`chatgpt-usage.test.ts`](../../models/chatgpt/test/chatgpt-usage.test.ts) checks when plan limits and reset counts expire.
- [Budget limits and saved stops](../../models/budgets/test/README.md) check which payers need a name,
  how the reply labels a stop and which call amounts may appear.
- [Conversation frames](../../connection/socket/test/conversation-frames.test.ts) check private budgets,
  spending stops, private replies and the notice to clear a reply.
- [`approvals.test.ts`](../../tools/approvals/test/approvals.test.ts) covers approval messages.
- [Call review examples](../../models/effects/test/README.md) check receipts and evidence.
- [`conversation-list.test.ts`](conversation-list.test.ts) checks the reply for an expired list cursor.
- [`chat-update.test.ts`](chat-update.test.ts) checks the four chat update names
  and the extra turn id required for a budget stop.

## How it connects

These checks exercise the [implementation](../src/README.md). The [model
tests](../../../models/main/test/README.md) check actual spending decisions.

See the [protocol guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/protocol/connection/socket/test/conversation-frames.test.ts
```
