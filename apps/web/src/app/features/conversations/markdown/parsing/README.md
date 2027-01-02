# Reading formatted messages

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Message formatting](../README.md) › Reading formatted messages

**Reading a conversation**

Receive the message text → **Recognise formatting and links** → Display the message

Messages arrive as plain text, even when the writer meant a heading, a link or a code
sample. OpenCrane works out which parts are which before showing the message. It does this
without letting the message run as part of the web page.

## What it is responsible for

Recognise supported formatting and classify links. Leave unsupported
destinations as text. The component decides whether a file is available
in this conversation.

## Main files

The [parser](markdown-parser.ts) separates [blocks and inline text](markdown.types.ts).
The [link tests](chat-links.spec.ts) check how the resulting links behave
with keyboard navigation and the browser’s origin.

## How it connects

The reply component takes the recognised blocks and displays them, then decides whether any
mentioned file is available in the conversation.

The [reply component](../assistant-markdown.component.ts) renders these
blocks. [Diagrams](../diagrams/README.md) wait for a complete code block.

### Business logic

```mermaid
flowchart TD
  decision{"Is the link destination supported?"} -->|Yes| yesPath["Make a working link"]
  decision -->|No| noPath["Leave it as text"]
```

- Supported formatting is recognised and each link is sorted by type.
- Links to unsupported destinations stay as text.
- A diagram waits until its code block is complete.

<details>
<summary>Technical details</summary>

A conversation can show headings, code, links and references without
turning the original message into executable HTML.

</details>

## How to run or test it

Run the [message formatting checks](../README.md#how-to-run-or-test-it).
The [reply tests](../assistant-markdown.component.spec.ts) also cover
line breaks, code blocks and workspace files.
