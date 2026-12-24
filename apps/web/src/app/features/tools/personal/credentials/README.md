# Keys and assistant choices

Connect a tool with a personal key and choose which assistants can use the saved account.

## What it is responsible for

Clear the typed key when submitting the form. Show the verified account before saving a
choice. Verifying a key gives no assistant permission to use it.

## Main files

The [key form](personal-key.component.ts) checks an account. The [assistant
list](key-assistants.component.ts) submits the member’s selection.

## How it connects

The [key store](../../../../../../state/tools/personal/credentials/personal-key.store.ts) verifies the account.
The [assistant store](../../../../../../state/tools/personal/credentials/key-assistants.store.ts) supplies
eligible assistants and follows the original save if a reply goes missing.

## How to run or test it

Run the [key tests](personal-key.component.spec.ts) and [choice
tests](key-assistants.component.spec.ts) with the [personal tools
suite](../README.md#how-to-run-or-test-it).
