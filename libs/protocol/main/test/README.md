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
- [File receipts](file-upload-receipt.test.ts) check the saved position and
  file id before the browser can confirm a save.
- [Member removal](member-removal.test.ts) checks the reviewed fields and the
  public command type.
- [Ownership](ownership.test.ts) checks both forms of appointment and the
  separate receipt for an owner who stepped down.
- [Child review](child-review.test.ts) checks that the reply includes the
  approved amount and distinguishes changed access from another conflict.
- [Live view](live-view.test.ts) checks the viewing ticket and the time limit
  on permission to show the assistant's desktop.

- [`account.test.ts`](account.test.ts) checks the details Account can show.
- [`overview.test.ts`](overview.test.ts) checks accepted actions and rejects incomplete or
  unsupported organisation task replies.
- [`audit-actor.test.ts`](audit-actor.test.ts) checks the identities allowed in change history.
- [`identity.test.ts`](identity.test.ts) checks sign-in, name suggestions and ownership results.
- [`tool-installation.test.ts`](tool-installation.test.ts) checks registration and missing tool details.
- [`tool-policy-reply.test.ts`](tool-policy-reply.test.ts) checks saved tool modes.
- [`tool-publication.test.ts`](tool-publication.test.ts) checks receipt fields and publication intent.
- [`personal-key.test.ts`](personal-key.test.ts) checks key receipts and saved consent details.
- [`key-assistants.test.ts`](key-assistants.test.ts) checks assistant lists and selection receipts.
- [`personal-profiles.test.ts`](personal-profiles.test.ts) checks account lists and revocation results.
- [`provider-switch-on-command.test.ts`](provider-switch-on-command.test.ts) checks both
  reviewed positions before managed calls start.
- [`provider-refusal.test.ts`](provider-refusal.test.ts) distinguishes a missing price from a denied choice.
- [`model-access.test.ts`](model-access.test.ts) keeps grant receipts separate from refusals.
- [`tool-access.test.ts`](tool-access.test.ts) checks audience limits and permission receipts.
- [`members.test.ts`](members.test.ts) checks pending access, conflicts and removal receipts.
- [`onboarding-entry.test.ts`](onboarding-entry.test.ts) checks which setup page to open.
- [`invitation-join.test.ts`](invitation-join.test.ts) checks session and acceptance replies.
- [`shared-assistants.test.ts`](shared-assistants.test.ts) checks assistant choices and results.
- [`persona.test.ts`](persona.test.ts) checks revision identity, approval and restart replies.
- [`welcome.test.ts`](welcome.test.ts) checks saved welcome, progress and archive replies.
- [`survey.test.ts`](survey.test.ts) checks the four saved answers through the public exports.
- [`chatgpt-usage.test.ts`](chatgpt-usage.test.ts) checks when plan limits and reset counts expire.
- [Saved stops](budget-stop.test.ts) check the reply labels and which call amounts may appear.
- [`member-budget.test.ts`](member-budget.test.ts) checks context messages with and without a private budget.
- [`approvals.test.ts`](approvals.test.ts) covers approval messages.
- [`effects.test.ts`](effects.test.ts) checks replies about action outcomes.
- [`conversation-list.test.ts`](conversation-list.test.ts) checks the reply for an expired list cursor.
- [`chat-update.test.ts`](chat-update.test.ts) checks the four chat update names
  and the extra turn id required for a budget stop.
- [`realtime.test.ts`](realtime.test.ts) covers live updates.

## How it connects

These checks exercise the [implementation](../src/README.md). The [model
tests](../../../models/main/test/README.md) check actual spending decisions.

See the [protocol guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- libs/protocol/main/test/member-budget.test.ts
```
