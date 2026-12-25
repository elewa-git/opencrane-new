# Preparing input for an assistant turn

Check the message sent to the model when a person attaches a file or uses Memory.

## What it is responsible for

Keep untrusted text distinct from instructions, respect the input size limit and
refuse remembered content that belongs to a different conversation or run.

## Main files

[Turn input tests](turn-input.test.ts) exercise the text and path checks, the
limit on recent uploads and the exact size of a complete escaped request.

## How it connects

The [turn input code](../../../src/turns/input/README.md) builds the text from
the message, attachments and prepared Memory. These tests need no model provider.

## How to run or test it

Run `nice -n 10 npx vitest run apps/computer/test/turns/input/` from the repository root.
