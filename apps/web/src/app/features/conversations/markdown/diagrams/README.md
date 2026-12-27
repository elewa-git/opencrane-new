# Diagrams in a reply

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Message formatting](../README.md) › Diagrams in a reply

**Reading a conversation**

Receive a diagram's source → **Draw the picture** → View or copy it

Some answers are easier to follow as a picture, such as the steps in an approval process.
When a reply contains a complete Mermaid diagram, OpenCrane tries to draw it inside the
chat. The written source remains available if drawing fails.

## What it is responsible for

Draw in an isolated browser frame. Stop waiting when a private reply
is removed. The conversation decides whether a block is ready to draw.

## Main files

The [diagram](mermaid-diagram.component.ts) loads the
[renderer](mermaid-renderer.ts) when needed. The
[template](mermaid-diagram.component.html) and [styles](mermaid-diagram.component.css)
show either the picture or its source. The [renderer tests](mermaid-renderer.spec.ts) check reuse and interruption.

## How it connects

The formatted reply supplies the source text and shows the finished picture or the source in
its place.

The [reply](../assistant-markdown.component.ts) supplies source text.
The [diagram store](../../../../../../state/conversations/markdown/diagram.store.ts)
prepares the result from an [isolated frame](../../../../../../public/mermaid-renderer.html).
[Copy feedback](../../../../../../state/conversations/markdown/reply-clipboard.store.ts)
belongs to this reply.

### Business logic

- The conversation decides when a block is ready, so an unfinished diagram stays as text.
- Drawing happens in an isolated browser frame.
- The page stops waiting for a drawing when its private reply is removed.

<details>
<summary>Technical details</summary>

A complete Mermaid code block can appear as a drawing. A person can still
copy the source if drawing fails or the reply ends before the block closes.

</details>

## How to run or test it

Run the [message formatting checks](../README.md#how-to-run-or-test-it).
Check both the saved drawing and the plain source when rendering fails.
