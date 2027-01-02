# Setup progress

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Shared tool controls](../README.md) › Setup progress

**Making an app available to assistants**

Register the integration → **See the current setup step** → Continue to the tool rules

Setting up an integration takes several steps across different pages. This indicator lists
them in order and marks the current one, so an administrator can see how far they have come
and what follows.

## What it is responsible for

List the steps in order and mark the current one. Completing a step never grants access to a
tool.

## Main files

The [step indicator](add-flow-steps.component.ts) supplies the labels and [ordered
list](add-flow-steps.component.html).

## How it connects

The installation and tool policy pages tell the indicator which step to mark.

The [installation pages](../../installation/README.md) and [tool
policy](../../policy/README.md) supply the current step.

## How to run or test it

Run the [step tests](add-flow-steps.component.spec.ts) and check the current step with a
screen reader.
