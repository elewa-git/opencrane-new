# Comparing reviewed tool definitions

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Tool requests and drafts](../README.md) › Comparing reviewed tool definitions

**Reviewing changes to a tool**

Save the latest catalogue → **Compare it with the reviewed tools** → Review the differences

A tool can change after an administrator has reviewed it. For example, a field may gain a
higher limit or disappear. This comparison shows what differs between the last reviewed
tools and the latest saved catalogue.

## What it is responsible for

Match tools by name and compare field names, limits and values. Reordering object fields is
harmless. Reordering array items can change the definition. A missing comparison keeps
review unavailable.

## Main files

The [catalogue comparison](tool-changes.ts) produces [changes and
summaries](tool-changes.types.ts). The [value comparison](tool-review-value.ts) checks
nested values by field.

## How it connects

The integration details page uses the summary to show an administrator what needs review.

The [definition checks](../../../../../libs/protocol/tools/definitions/README.md) validate
saved schemas. The [integration details](../details/integration-detail.store.ts) show what an
administrator needs to review.

### Business logic

```mermaid
flowchart TD
  decision{"Is a comparison available?"} -->|Yes| yesPath["Show changes for review"]
  decision -->|No| noPath["Keep review unavailable"]
```

- Tools are matched by name, then compared by field names, limits and values.
- A new order of object fields is harmless, while a new order of array items can change the
  definition.

## How to run or test it

Run the [comparison tests](tool-changes.spec.ts) with added, removed and changed fields.
Check the resulting [review
page](../../../src/app/features/tools/integrations/review/checks/review-changes.spec.ts).
