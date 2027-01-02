# Resource grant validators

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Resource grant events](../README.md) › Resource grant validators

**Sharing resources with a team**

Give or withdraw access → **Check who and what changed** → Show the resulting access

Access may be given to one member, a whole team or an assistant. These source files check
what was recorded when an admin or automated process gave or withdrew it. Callers remain
responsible for deciding who may act.

## What it is responsible for

Check the fields recorded when an admin or an automated process gives
or withdraws access to a resource. Callers decide who can act.

## Main files

[Grant checks](grants.ts) keep a grant and its revocation distinct so that
earlier revocations can omit the kind of recipient.
[Recipient checks](recipients.ts) define the three kinds of recipient and
identify the source of access shown in a member review.

[Grant changes](changes.ts) distinguish read and write access to saved facts.
They name the requested commands, the events confirmed
by a receipt and the states displayed in Web. The [grant types](grants.types.ts) follow
the same values when Projections reads a row.

[Legacy identifiers](legacy-identifier.ts) reproduce earlier team and grant receipt lookups
when replaying an existing installation.

## How it connects

The [event registry](../../tools/records/src/mcp-events.ts) and access readers use
the same schemas. Their identifiers follow the [shared field rules](../../fields/README.md).

### Business logic

- Grants and withdrawals have separate checks, so earlier withdrawals can omit the kind of
  recipient.
- Older team and grant receipts are found with the original identifiers.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
