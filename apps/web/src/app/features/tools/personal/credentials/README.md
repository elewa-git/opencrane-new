# Keys and assistant choices

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Personal connections](../README.md) › Keys and assistant choices

**Connecting a tool with a personal key**

Enter a personal key → **Check the account it opens** → Choose which assistants can use it

Some tools recognise a person by a key from that person's own account. A member enters the
key here, sees which account it belongs to and then picks the assistants that may use it.

## What it is responsible for

Clear the typed key when submitting the form. Show the verified account before saving a
choice. Verifying a key gives no assistant permission to use it.

## Main files

The [key form](personal-key.component.ts) checks an account. The [assistant
list](key-assistants.component.ts) submits the member’s selection.

## How it connects

The key store verifies the account, and the assistant store supplies the eligible assistants
and saves the member's selection.

The [key store](../../../../../../state/tools/personal/credentials/personal-key.store.ts) verifies the account.
The [assistant store](../../../../../../state/tools/personal/credentials/key-assistants.store.ts) supplies
eligible assistants and follows the original save if a reply goes missing.

### Business logic

```mermaid
flowchart TD
  decision{"Was the account verified?"} -->|Yes| yesPath["The member can choose assistants"]
  decision -->|No| noPath["No choice can be saved"]
```

- The typed key is cleared when the form is submitted.
- Verifying a key gives no assistant permission to use the account.
- If the reply to a saved choice goes missing, the store follows the original save.

## How to run or test it

Run the [key tests](personal-key.component.spec.ts) and [choice
tests](key-assistants.component.spec.ts) with the [personal tools
suite](../README.md#how-to-run-or-test-it).
