# Check a saved tool registration

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Tool connection registration](../README.md) › Check a saved tool registration

**Connecting a personal tool account**

Admin approves an account check → **Find the matching saved review** → Gateway verifies the account

Before a member's account can be verified, the system must know which server and tool an
administrator approved. This code finds that answer in saved records. It sends no requests
and collects no credentials.

## What it is responsible for

Check the supplied records without starting a request or retrieving a credential.

## Main files

- [Server checks](server.ts) compare the connection, account mode and latest catalogue.
- [Refusals](refusal.ts) identify an unavailable check without returning private details.
- [Identity checks](identity.ts) find the reviewed tool and bind the verified account to it.

## How it connects

The personal key step uses the result to ask Gateway for verification, while the accounts
package uses it to check the sign-in address.

Use the [tool policy](../../../review/src/choices.ts) to check publication.
[Personal keys](../../personal/README.md) asks Gateway to verify the account.
[Tool accounts](../../../accounts/README.md) checks the address used for sign-in.

### Business logic

```mermaid
flowchart TD
  decision{"Do the saved records match?"} -->|Yes| yesPath["Return the approved account check"]
  decision -->|No| noPath["Refuse without private details"]
```

- The connection, account type and latest tool list must all agree.
- The verified account is tied to the reviewed tool that identified it.
- When a check is unavailable, the refusal keeps private details hidden.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it). They do not use live credentials.
