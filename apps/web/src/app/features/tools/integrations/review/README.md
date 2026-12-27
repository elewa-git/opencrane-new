# Reviewing an integration for publication

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Integrations](../README.md) › Reviewing an integration for publication

**Publishing a shared tool server**

Set the tool rules → **Review account and audience** → Publish the integration

An administrator has chosen how a new tool server should behave and is almost ready to
publish it. This last look confirms whether members need their own account and shows which
people and assistants have been chosen to use the server.

## What it is responsible for

Ask for a read-only identity tool when members need a personal key. Keep publication
unavailable while required checks are missing or stale.

## Main files

The [account review](account-review.component.ts) shows which identity check will run. The
[confirmation](initial-review-confirmation.component.ts) presents the reviewed settings and
audience.

## How it connects

The integration detail page opens this review, and the publication store checks the saved
choices and original command.

The [detail page](../details/README.md) opens this review. The [publication
store](../../../../../../state/tools/publication/README.md) checks the saved choices and
original command.

### Business logic

```mermaid
flowchart TD
  decision{"Are all required checks current?"} -->|Yes| yesPath["Publication is available"]
  decision -->|No| noPath["Publication stays unavailable"]
```

- When members need a personal key, the administrator must name a read-only tool that can
  identify the account.
- Publication stays unavailable while a required check is missing or out of date.

## How to run or test it

Run the [review scenarios](checks/README.md) for an initial setup and changes to an existing
tool.
