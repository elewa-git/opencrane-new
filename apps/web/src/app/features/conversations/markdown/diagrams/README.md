# Diagrams in a reply

A complete Mermaid code block can appear as a drawing. A person can still
copy the source if drawing fails or the reply ends before the block closes.

## What it is responsible for

Draw in an isolated browser frame. Stop waiting when a private reply
is removed. The conversation decides whether a block is ready to draw.

## Main files

The [diagram](mermaid-diagram.component.ts) loads the
[renderer](mermaid-renderer.ts) when needed. The
[template](mermaid-diagram.component.html) and [styles](mermaid-diagram.component.css)
show either the picture or its source. The [renderer tests](mermaid-renderer.spec.ts) check reuse and interruption.

## How it connects

The [reply](../assistant-markdown.component.ts) supplies source text.
The [diagram store](../../../../../../state/conversations/markdown/diagram.store.ts)
prepares the result from an [isolated frame](../../../../../../public/mermaid-renderer.html).
[Copy feedback](../../../../../../state/conversations/markdown/reply-clipboard.store.ts)
belongs to this reply.

## How to run or test it

Run the [message formatting checks](../README.md#how-to-run-or-test-it).
Check both the saved drawing and the plain source when rendering fails.
