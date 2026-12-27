# Identity reply checks

The session fields Web may use depend on which page is open.

## What it is responsible for

Keep only the fields needed to check a sign-in or suggest a name. Reject
a claim result the website does not understand.

## Main files

[Identity](identity.ts) defines both session checks, the first-owner
results and the refusal reasons the website recognises.
[Sign-in](sign-in.ts) names the browser paths and the rejection codes that
select an explanation. Web supplies the wording.

## How it connects

[Web](../../../../../apps/web/state/identity/README.md) applies these
checks after reading the HTTP reply. The server decides who has access.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
