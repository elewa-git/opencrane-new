# Who can use an integration

Check who may use a tool and which web domains the organisation permits.

## What it is responsible for

Read people and assistants before proposing a grant. Check the original request after an
uncertain save and keep private names out of stored retry details.

## Main files

The [audience store](tool-audience.store.ts) tracks grants and refusals.
The [editor types](tool-audience.types.ts) limit direct edits to people and assistants. The [access
explanation](tool-access-explanation.store.ts) checks a person and assistant together. The
[check states](tool-access.types.ts) distinguish missing details from revoked access. The
[domain store](web/web-domains.store.ts) saves the exact list the administrator reviewed.

## How it connects

The [grant choices](../../access/README.md) match the saved action to its receipt.
The [access checks](../../../../../libs/protocol/tools/access/README.md) read the
grants and the original command reference before Web updates the editor.
The [policy page](../../../src/app/features/tools/policy/README.md) chooses the audience.
[Integration details](../../../src/app/features/tools/integrations/README.md) display access
checks and allowed domains.

## How to run or test it

Run the [access tests](access.store.spec.ts) for an incomplete list or expired access. The
[domain tests](web/web-domains.store.spec.ts) check the revision needed for a change.
