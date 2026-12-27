# Tool events

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Tool events

**Keeping records of assistant tools**

Server reports its tools → **Check the tool record** → Website reads the catalogue

Before a member can review a tool, the website needs a reliable account of what its server
offers. These records keep that catalogue consistent for everyone who reads it. They also
cover the later history, including approvals, credential use, calls and hosted servers.

## What it is responsible for

Check discovery, inspection, credential use and approval cancellations. [Tools](../../tools/README.md)
owns the decision to accept a change to a catalogue.

## Main files

[Approval requests](approval-requests/README.md) checks what a member is asked to review.
[Approvals](approvals/README.md) checks decisions and cancellation reasons.
[Calls](calls/README.md) checks identifiers, dispatch starts and evidence of the outcome.
[Catalogue](catalogue/README.md) checks tool descriptions and hosted runs.
[Revisions](revisions/README.md) checks definitions and compares review evidence in Node.
[Credentials](credentials/README.md) checks what a tool requests at startup and records for one call.
[Permissions](permissions/README.md) checks saved personal choices and combines them with policy.
[Gateway](gateway/README.md) checks the requested routes and delivery confirmations.
[Requests](requests/README.md) records which tool a member wants and the answer.
[Hosted images](images/README.md) checks claims, retries and scanner receipts.
[Instances](instances/README.md) checks starts, observations and stops for one tool server.
[Registration](registration/README.md) distinguishes remote services from hosted images.

## How it connects

The [event registry](records/src/mcp-events.ts) and
[website contract](../../protocol/tools/policy/src/integrations.ts) read the same fields.
The [approval card](../../protocol/tools/approvals/src/approvals.ts) uses the same cancellation reasons as the
[event registry](../main/src/registry.ts). [Models](../../models/main/README.md) checks a release against the approved request and account.

### Business logic

- Tools decides whether to accept a catalogue change.

## How to run or test it

Run the [approval](approvals/README.md#how-to-run-or-test-it), [catalogue](catalogue/README.md#how-to-run-or-test-it) and
[credential checks](credentials/README.md#how-to-run-or-test-it) at the repository root.
