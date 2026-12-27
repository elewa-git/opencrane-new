# Catalogue permission messages

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Catalogue approval](../README.md) › Catalogue permission messages

**Reviewing a service's tools**

Catalogue agent asks for a page → **Check the request against saved policy** → Gateway receives a decision

A service's tool list can span several pages, and its registration might change while they
are being read. Each page request is therefore checked against the current registration and
policy. Permission covers a single page of one registered catalogue.

## What it is responsible for

Keep each request specific to a single page of a registered catalogue.
Leave the address and cursor with the Gateway worker.

## Main files

[Reference validation](reference.ts) checks the installation and refresh
positions. [Reference types](reference.types.ts) pin the job and define the callback that
returns a decision for the same request. The [decision](decision.ts)
compares it with the current registration and policy on every read.

## How it connects

Gateway and Approver use these shared messages to exchange references and a decision, while
the address and cursor stay with the Gateway worker.

Use the shared [record IDs](../../../events/fields/src/ids.ts) and
[read methods](../../../protocol/tools/requests/src/inventory.types.ts).
The [catalogue reader](../../catalogue-authority/src/catalogue-authority.ts)
checks the event stream. Gateway and Approver exchange only the references.

### Business logic

- Installation and refresh requests are checked differently, because a refresh must follow
  an existing registration.
- The returned decision must belong to the same request.

<details>
<summary>Technical details</summary>

Check each page request before either service relies on it.

</details>

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
