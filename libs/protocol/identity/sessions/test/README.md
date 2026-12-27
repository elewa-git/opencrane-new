# Session and claim examples

An unreadable session must never confirm that a person is signed in.

## What it is responsible for

Compare the replies a sign-in check and a form can use. Check the known
claim results and how a new refusal reason reaches the browser.

## Main files

[Identity examples](identity.test.ts) use missing and malformed names,
signed-out sessions and accepted or refused claims.
[Name examples](name-suggestion.test.ts) distinguish a signed-out member
from a member whose account has no name to suggest on the survey.

## How it connects

The tests pass messages to the [checks](../src/identity.ts) in memory.
They need no user account or running service.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/identity/sessions/test` at the root.
