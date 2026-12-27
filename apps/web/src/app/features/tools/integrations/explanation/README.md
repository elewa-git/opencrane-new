# Explaining access to a tool

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Integrations](../README.md) › Explaining access to a tool

**Managing apps that assistants can use**

Choose a tool, person and assistant → **Compare the separate access checks** → See why use is allowed, blocked or unknown

When an assistant cannot use a tool, the cause may lie with the person, the assistant or the
connected account. This view shows each check separately so an administrator can see where
the difficulty is.

## What it is responsible for

Keep the member, assistant and account checks distinct. If the check is incomplete, show
that the answer is unavailable.

## Main files

The [explanation component](tool-access-explanation.component.ts) displays the [individual
checks](tool-access-explanation.component.html).

## How it connects

The detail page identifies the tool, and the access store checks the person and assistant
together.

The [detail page](../details/README.md) identifies the tool. The [access
store](../../../../../../state/tools/access/README.md) checks the person and assistant
together.

### Business logic

- An incomplete check is shown as unavailable, with no promise that the tool can be used.

## How to run or test it

Run the [access tests](../../../../../../state/tools/access/access.store.spec.ts) and
[detail tests](../details/integration-detail.component.spec.ts) with an unavailable result.
