# Setup progress

Show administrators where they are in an integration setup.

## What it is responsible for

List the steps in order and mark the current one. Completing a step never grants access to a
tool.

## Main files

The [step indicator](add-flow-steps.component.ts) supplies the labels and [ordered
list](add-flow-steps.component.html).

## How it connects

The [installation pages](../../installation/README.md) and [tool
policy](../../policy/README.md) supply the current step.

## How to run or test it

Run the [step tests](add-flow-steps.component.spec.ts) and check the current step with a
screen reader.
