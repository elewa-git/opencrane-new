# Browser message tests

These tests catch mismatches between messages the server sends and messages the browser accepts.

## What it is responsible for

Check required fields, reject malformed messages and keep older saved replies readable when
optional fields appear.

## Main files

- [Message fields](message-fields.test.ts) check extra JSON fields from newer servers.
  The socket must keep every event key for the registry to check.
- [Add-on requests](addon-requests.test.ts) check trimmed text and reject
  internal details in a reply.
- [Memory targets](memory-target.test.ts) check the fact path and distinguish
  a human correction from an assistant correction.
- [File receipts](../../record/receipts/test/file-upload-receipt.test.ts) check the saved position and
  file id before the browser can confirm a save.
- [Member removal](member-removal.test.ts) checks the reviewed fields and the
  public command type.
- [Child review](child-review.test.ts) checks that the reply includes the
  approved amount and distinguishes changed access from another conflict.
- [`account.test.ts`](account.test.ts) checks the details Account can show.
- [`overview.test.ts`](overview.test.ts) checks accepted actions and rejects incomplete or
  unsupported organisation task replies.
- [`tool-policy-reply.test.ts`](tool-policy-reply.test.ts) checks saved tool modes.
- [`tool-publication.test.ts`](tool-publication.test.ts) checks receipt fields and publication intent.
- [`personal-key.test.ts`](personal-key.test.ts) checks key receipts and saved consent details.
- [`key-assistants.test.ts`](key-assistants.test.ts) checks assistant lists and selection receipts.
- [`personal-profiles.test.ts`](personal-profiles.test.ts) checks account lists and revocation results.
- [Chat default tests](../../models/chat-default/test/README.md) check the reviewed positions before managed calls start.
- [Provider refusals](../../models/providers/test/README.md) distinguish missing prices from denied choices.
- [`model-access.test.ts`](model-access.test.ts) keeps grant receipts separate from refusals.
- [`tool-access.test.ts`](tool-access.test.ts) checks audience limits, permission receipts
  and the recipient and grant states shared with the model editor.
- [`members.test.ts`](members.test.ts) checks pending access, conflicts and removal receipts.
- [`onboarding-entry.test.ts`](onboarding-entry.test.ts) checks which setup page to open.
- [`invitation-join.test.ts`](invitation-join.test.ts) checks session and acceptance replies.
- [Shared assistant tests](../../agents/shared/test/README.md) check choices and results.
- [`persona.test.ts`](persona.test.ts) checks revision identity, approval and restart replies.
- [`welcome.test.ts`](welcome.test.ts) checks saved welcome, progress and archive replies.
- [`survey.test.ts`](survey.test.ts) checks the four saved answers through the public exports.
- [`chatgpt-usage.test.ts`](chatgpt-usage.test.ts) checks when plan limits and reset counts expire.
- [Budget limits and saved stops](../../models/budgets/test/README.md) check which payers need a name,
  how the reply labels a stop and which call amounts may appear.
- [`member-budget.test.ts`](member-budget.test.ts) checks context messages with and without a private budget.
- [`approvals.test.ts`](../../tools/approvals/test/approvals.test.ts) covers approval messages.
- [Call review examples](../../models/effects/test/README.md) check receipts and evidence.
- [`conversation-list.test.ts`](conversation-list.test.ts) checks the reply for an expired list cursor.
- [`chat-update.test.ts`](chat-update.test.ts) checks the four chat update names
  and the extra turn id required for a budget stop.
- [`realtime.test.ts`](realtime.test.ts) checks that the shared socket accepts
  [member updates](../../people/updates/README.md) in both directions.

## How it connects

These checks exercise the [implementation](../src/README.md). The [model
tests](../../../models/main/test/README.md) check actual spending decisions.

See the [protocol guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/protocol/main/test/member-budget.test.ts
```
