# Reviewing tool rules

Show the available modes for each tool and explain why an option may be blocked.

## What it is responsible for

Offer edits against the current catalogue. Let the administrator check an uncertain save
before trying again or returning to the integration.

## Main files

The [editor](tool-policy.component.ts) displays [mode choices](tool-policy.component.html)
and restores focus after checking a change.

## How it connects

The [policy store](../../../../../../state/tools/policy/README.md) holds the draft and
verifies saved replies. The [audience editor](../tool-audience.component.ts) handles access
separately.

## How to run or test it

Run the [editor tests](tool-policy.component.spec.ts) for saved policies and the [first
review](initial-review.spec.ts) for an unpublished integration.
