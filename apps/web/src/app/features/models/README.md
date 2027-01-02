# Models in the website

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › Models in the website

**Setting up and paying for AI**

Connect a provider → **Choose models and access** → Check limits and charges

An organisation needs to decide which AI models people can use and how the calls will be
paid for. These pages let owners and admins connect providers, choose models, see spending
limits and check recorded charges.

## What it is responsible for

- Connect providers and choose which models members and assistants can use.
- Show the organisation's spending limits and recorded charges.
- Let an admin review a call that still needs evidence.
- Keep provider setup available beside the budget that will pay for calls.

## Main files

The [Spending page](spending/README.md) displays limits and opens a review for one call.
The [provider controls](providers/README.md) let an admin check a connection
and manage access to models.

## How it connects

Owners and admins reach the Spending and Models pages from the organisation menu, and the
server checks their permission before recording a change.

The [organisation menu](../organisation/README.md) opens Spending and Models.
[Server](../../../../../server/README.md) checks permissions and records changes.
Both pages also use [shared controls](../../elements/README.md).

### Business logic

```mermaid
flowchart TD
  decision{"Does the call need evidence?"} -->|Yes| yesPath["Open it for review"]
  decision -->|No| noPath["Show recorded charge"]
```

- Members and assistants can be offered the models chosen by an owner or admin.
- A call that still needs evidence can be opened for an admin's review.
- Provider setup stays available beside the budget that will pay for calls.

## How to run or test it

Run the [provider tests](providers/README.md#how-to-run-or-test-it) and
[Spending tests](spending/README.md#how-to-run-or-test-it) from the repository root.
