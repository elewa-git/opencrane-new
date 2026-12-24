# Comparing reviewed tool definitions

Explain what changed between the last reviewed tools and the latest saved catalogue.

## What it is responsible for

Match tools by name and compare field names, limits and values. Reordering object fields is
harmless. Reordering array items can change the definition. A missing comparison keeps
review unavailable.

## Main files

The [catalogue comparison](tool-changes.ts) produces [changes and
summaries](tool-changes.types.ts). The [value comparison](tool-review-value.ts) checks
nested values by field.

## How it connects

The [definition checks](../../../../../libs/protocol/tools/definitions/README.md) validate
saved schemas. The [integration details](../details/integration-detail.store.ts) show what an
administrator needs to review.

## How to run or test it

Run the [comparison tests](tool-changes.spec.ts) with added, removed and changed fields.
Check the resulting [review
page](../../../src/app/features/tools/integrations/review/checks/review-changes.spec.ts).
