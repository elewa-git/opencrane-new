# Preparing input for an assistant turn

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Assistant turns](../README.md) › Preparing input for an assistant turn

**Running an assistant's turn**

Collect the message, files and Memory → **Check and combine the text** → Send the input to the model

A person's message may arrive with an attached file or remembered information. The Computer
combines these into one input while keeping untrusted text distinct from instructions. A
failure in these checks could mean that file content is treated as an instruction, an
oversized request is accepted or Memory from another conversation is included.

## What it is responsible for

Keep untrusted text distinct from instructions, respect the input size limit and
refuse remembered content that belongs to a different conversation or run.

## Main files

[Turn input tests](turn-input.test.ts) exercise the text and path checks, the
limit on recent uploads and the exact size of a complete escaped request.

## How it connects

The turn input code builds the text, and these tests examine it directly without needing a
model provider.

The [turn input code](../../../src/turns/input/README.md) builds the text from
the message, attachments and prepared Memory. These tests need no model provider.

### Business logic

- Remembered content from a different conversation or run is refused.
- The size limit applies to the complete escaped request, and recent uploads have their own
  limit.

## How to run or test it

Run `nice -n 10 npx vitest run apps/computer/test/turns/input/` from the repository root.
