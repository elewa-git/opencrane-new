# Publishing a reviewed integration

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Tool requests and drafts](../README.md) › Publishing a reviewed integration

**Publishing an integration**

Select permission choices → **Confirm the reviewed publication** → Check the published result

An administrator needs to publish the same tools and rules they reviewed. This step keeps
the account mode, exact catalogue and permission choices together until publication is
confirmed.

## What it is responsible for

Require a current review before publishing. If the reply is lost, check the original change
before offering another request. Publication alone never grants a person or assistant
access.

## Main files

The [confirmation store](initial-review-confirmation.store.ts) checks who can use the
integration. The [review checks](initial-review.types.ts) distinguish the audience
from the connection facts. The [review command](review-command.ts) binds the choices to the exact
catalogue. The [saved reference](publication-reference.ts) and [publication
check](publication-ready.ts) identify which result applies.

## How it connects

The policy editor supplies the selected modes, and the integration detail store follows the
publication command to its result.

The [audience checks](../../../../../libs/protocol/tools/access/README.md) require
current grants before an admin confirms a first publication.
The [integration detail store](../details/integration-detail.store.ts) follows the command. The
[policy editor](../../../src/app/features/tools/policy/rules/README.md) supplies the
selected modes.

### Business logic

```mermaid
flowchart TD
  decision{"Is the review current?"} -->|Yes| yesPath["Check any remaining publication requirements"]
  decision -->|No| noPath["Require a current review"]
```

- Publishing requires a current review, and a first publication also requires current
  grants.
- If the reply is lost, the original change is checked before another request is offered.

## How to run or test it

Run the [publication
checks](../../../src/app/features/tools/integrations/review/checks/publication-ready.spec.ts) and [review
checks](../../../src/app/features/tools/integrations/review/checks/review-changes.spec.ts) for outdated
details and a lost reply.
