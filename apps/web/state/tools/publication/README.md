# Publishing a reviewed integration

Keep the selected account mode, catalogue and permission choices together for publication.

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

The [audience checks](../../../../../libs/protocol/tools/access/README.md) require
current grants before an admin confirms a first publication.
The [integration detail store](../details/integration-detail.store.ts) follows the command. The
[policy editor](../../../src/app/features/tools/policy/rules/README.md) supplies the
selected modes.

## How to run or test it

Run the [publication
checks](../../../src/app/features/tools/integrations/review/checks/publication-ready.spec.ts) and [review
checks](../../../src/app/features/tools/integrations/review/checks/review-changes.spec.ts) for outdated
details and a lost reply.
