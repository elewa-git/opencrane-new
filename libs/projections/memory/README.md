# Memory projections

The tool register must recognise which saved reviews came from OpenCrane
when it installed the built-in Memory tools.

## What it is responsible for

Check those reviews during replay. The [Memory domain](../../memory/README.md)
owns the contents of a person's memory and the rules for searching it.

## Main files

[Installation](installation/README.md) compares each saved tool and choice
with the lists that OpenCrane has shipped.

## How it connects

[Tool policy](../main/src/tool-policy.ts) calls the review check while reading
saved events. The check uses only the current policy and the saved review.

## How to run or test it

Run the [installation and replay cases](installation/README.md#how-to-run-or-test-it).
