# Reading formatted messages

A conversation can show headings, code, links and references without
turning the original message into executable HTML.

## What it is responsible for

Recognise supported formatting and classify links. Leave unsupported
destinations as text. The component decides whether a file is available
in this conversation.

## Main files

The [parser](markdown-parser.ts) separates [blocks and inline text](markdown.types.ts).
The [link tests](chat-links.spec.ts) check how the resulting links behave
with keyboard navigation and the browser’s origin.

## How it connects

The [reply component](../assistant-markdown.component.ts) renders these
blocks. [Diagrams](../diagrams/README.md) wait for a complete code block.

## How to run or test it

Run the [message formatting checks](../README.md#how-to-run-or-test-it).
The [reply tests](../assistant-markdown.component.spec.ts) also cover
line breaks, code blocks and workspace files.
