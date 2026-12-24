# Explaining access to a tool

Show why a named person and assistant may or may not be able to use a particular tool.

## What it is responsible for

Keep the member, assistant and account checks distinct. If the check is incomplete, show
that the answer is unavailable.

## Main files

The [explanation component](tool-access-explanation.component.ts) displays the [individual
checks](tool-access-explanation.component.html).

## How it connects

The [detail page](../details/README.md) identifies the tool. The [access
store](../../../../../../state/tools/access/README.md) checks the person and assistant
together.

## How to run or test it

Run the [access tests](../../../../../../state/tools/access/access.store.spec.ts) and
[detail tests](../details/integration-detail.component.spec.ts) with an unavailable result.
