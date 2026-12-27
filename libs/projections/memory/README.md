# Memory projections

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Memory projections

**Setting up built-in Memory**

Install the Memory tools → **Recognise the saved review** → Rebuild the tool register

OpenCrane reviews its built-in Memory tools when it installs them. Later, the tool register
needs to recognise that review while rebuilding its history. This part checks that the saved
review matches a list OpenCrane has shipped.

## What it is responsible for

Check those reviews during replay. Build the word search index for saved facts, and keep
revision keys and maintenance records. The [Memory domain](../../memory/README.md)
owns the memory rules and authorised operations.

## Main files

[Installation](installation/README.md) compares each saved tool and choice
with the lists that OpenCrane has shipped.

[Facts](facts/README.md) builds the searchable facts and revision links that memory history reads.

[Key custody](key-custody/README.md) checks the size of a proposed fact or correction and manages its revision key.

[Maintenance](maintenance/README.md) selects whole facts that fit the review limit for the nightly memory job.

## How it connects

The tool policy calls this check while reading saved events and uses the answer when
rebuilding the register.

[Tool policy](../tools/policy/README.md) calls the review check while reading
saved events. The check uses only the current policy and the saved review.

### Business logic

- Every saved tool and choice is compared with the shipped lists.
- The check uses only the current policy and the saved review. It does not read a person's
  memory.

## How to run or test it

Run the [installation and replay cases](installation/README.md#how-to-run-or-test-it).
