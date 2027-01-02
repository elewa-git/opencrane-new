# Verifying one personal account

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Agents](../../../README.md) › [Personal agents](../../README.md) › [Personal account verification agent](../README.md) › Verifying one personal account

**Connecting a personal account**

Check the tool name → **Ask the identity tool once** → Return a valid identifier

When a member connects an account, the system needs a reliable answer about whose account it
is. This code asks the reviewed identity tool one fixed question and checks the identifier
that comes back. It sends empty arguments, so no extra details are passed along.

## What it is responsible for

Build a fresh request with empty arguments. Refuse an invalid tool name or
account identifier. Leave the key and destination with Agent Gateway.

## Main files

- [Request](check.ts) checks the name, invokes the callback once and checks the subject.
- [Types](check.types.ts) describe the request and the only operation the agent can use.

## How it connects

The [tool name rules](../../../../protocol/tools/requests/src/name.ts) also apply
during discovery. The [account contract](../../../../events/connections/main/src/accounts.ts)
defines a valid subject. Gateway supplies the operation after checking access.

### Business logic

- An invalid tool name is refused before the call is made.
- An invalid account identifier is refused and never returned.
- The key and the choice of destination stay with Agent Gateway.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) from the root.
