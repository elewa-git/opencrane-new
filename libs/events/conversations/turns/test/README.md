# Turn record examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Assistant turns](../README.md) › Turn record examples

**Testing assistant turn compatibility**

Change turn validation rules → **Run accepted and malformed examples** → Keep older turns readable

Conversations can contain turns saved in an earlier format, and readers must still be able
to open them. These tests try valid and malformed records for execution choices, outcomes,
posted messages and both kinds of stop. They would catch a change that makes older turns
unreadable, accepts a plan reference without a digest or allows turn fields that do not
belong on a post.

## What it is responsible for

Check execution choices, private outcomes, posted messages and both kinds of stop.
Exercise every author and text format. Refuse plan references without a digest
and turn fields that do not belong to a post.

## Main files

[Turn examples](turns.test.ts) exercise the accepted values and malformed records.

## How it connects

The examples call [the validators](../src/README.md) directly. They need no
running Computer, service or database.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
