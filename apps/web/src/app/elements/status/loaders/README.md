# Loading indicators

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Shared controls](../../README.md) › [Status messages and loading indicators](../README.md) › Loading indicators

**Waiting for a result**

Ask the assistant a question → **See that work is under way** → Read the reply

A still screen can leave someone wondering whether anything is happening. These indicators
show activity beside a label or hold space for content that has yet to arrive.

## What it is responsible for

Keep the indicator decorative. The screen supplies the words that explain
what is happening and decides when to stop showing progress.

## Main files

The [flutter indicator](flutter-loader.component.ts) sits beside a label.
The [paper fold](fold-loader.component.ts) uses a
[folding animation](fold-loader.component.css). The
[grain placeholder](grain-loader.component.ts) takes a width and height.

## How it connects

Chat shows the paper fold while the assistant is working, and the status examples show all
three indicators together.

[Status examples](../../../features/organisation/states/README.md)
show the three indicators together. [Chat](../../../features/conversations/workspace/README.md)
uses the fold while the assistant is working.

### Business logic

```mermaid
flowchart TD
  decision{"Does the person prefer reduced motion?"} -->|Yes| yesPath["Show a still indicator"]
  decision -->|No| noPath["Show the animation"]
```

- The indicators are decorative, so the screen must supply words that explain the wait.
- Each indicator stays still for people who prefer reduced motion.

## How to run or test it

Use the [example page checks](../../../features/organisation/states/README.md#how-to-run-or-test-it).
Compare normal motion with the browser set to reduce motion.
