# Loading indicators

Screens can show activity beside a label or reserve room for content that
has yet to arrive. Each indicator stays still if the person prefers reduced motion.

## What it is responsible for

Keep the indicator decorative. The screen supplies the words that explain
what is happening and decides when to stop showing progress.

## Main files

The [flutter indicator](flutter-loader.component.ts) sits beside a label.
The [paper fold](fold-loader.component.ts) uses a
[folding animation](fold-loader.component.css). The
[grain placeholder](grain-loader.component.ts) takes a width and height.

## How it connects

[Status examples](../../../features/organisation/states/README.md)
show the three indicators together. [Chat](../../../features/conversations/workspace/README.md)
uses the fold while the assistant is working.

## How to run or test it

Use the [example page checks](../../../features/organisation/states/README.md#how-to-run-or-test-it).
Compare normal motion with the browser set to reduce motion.
