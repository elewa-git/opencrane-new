# People source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [People and access](../../README.md) › [Main](../README.md) › People source

**Changing roles and ending membership**

Administrator requests a change → **Check the role change or removal** → Save the result

Changing someone's role or removing them affects what they can do across an organisation.
Keeping these checks together means different parts of OpenCrane can rely on the same answer.

## What it is responsible for

Keep role and removal decisions together while the server chooses the account
and handles the HTTP request.

## Main files

- [Membership](membership/README.md) handles roles, removals, departure checks and personal
  assistant IDs.
- [Membership results](models/README.md) describe what an administrator can learn about cleanup.

## How it connects

The server chooses the account and handles the web request, while the Ops worker uses the
departure checks. Models and Conversations use [Access](../../access/README.md) to check
permissions and chat participation.

Callers import the checks they use from the [named modules](../package.json).
The [package guide](../README.md)
shows the libraries that supply events, read tables and permission receipts.

### Business logic

- Role changes move someone between member and administrator.
- A saved removal ends access while cleanup continues.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
