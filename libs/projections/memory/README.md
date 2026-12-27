# Memory projections

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Memory projections

**Setting up built-in Memory**

Install the Memory tools → **Recognise the saved review** → Rebuild the tool register

OpenCrane reviews its built-in Memory tools when it installs them. Later, the tool register
needs to recognise that review while rebuilding its history. This part checks that the saved
review matches a list OpenCrane has shipped.

## What it is responsible for

Check those reviews during replay. The [Memory domain](../../memory/README.md)
owns the contents of a person's memory and the rules for searching it.

## Main files

[Installation](installation/README.md) compares each saved tool and choice
with the lists that OpenCrane has shipped.

## How it connects

The tool policy calls this check while reading saved events and uses the answer when
rebuilding the register.

[Tool policy](../tools/policy/src/tool-policy.ts) calls the review check while reading
saved events. The check uses only the current policy and the saved review.

### Business logic

- Every saved tool and choice is compared with the shipped lists.
- The check uses only the current policy and the saved review. What a person's memory
  contains and how it is searched are handled elsewhere.

## How to run or test it

Run the [installation and replay cases](installation/README.md#how-to-run-or-test-it).
