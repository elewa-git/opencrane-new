# Session and claim examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Identity replies](../../README.md) › [Sign-in and first ownership](../README.md) › Session and claim examples

**Signing in to OpenCrane**

Prepare session and claim replies → **Check good and damaged examples** → Show any reply that is misread

An unreadable session must never confirm that a person is signed in. These examples cover
missing and malformed names, signed-out sessions, and accepted or refused claims. A failure
could mean that Web trusts a damaged reply or misreads a claim.

## What it is responsible for

Compare the replies a sign-in check and a form can use. Check the known
claim results and how a new refusal reason reaches the browser.

## Main files

[Identity examples](identity.test.ts) use missing and malformed names,
signed-out sessions and accepted or refused claims.
[Name examples](name-suggestion.test.ts) distinguish a signed-out member
from a member whose account has no name to suggest on the survey.

## How it connects

Maintainers run the examples against the identity checks in memory, with no user account or
running service. They also show how a new refusal reason reaches the browser and separate a
signed-out member from one whose account has no name to suggest.

The tests pass messages to the [checks](../src/identity.ts) in memory.
They need no user account or running service.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/identity/sessions/test` at the root.
