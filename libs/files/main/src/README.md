# File operations

Help Server decide which saved attachments it can return to a member.

## What it is responsible for

Check the file list and the requested upload after Server checks chat access.

## Main files

- [Delivery](delivery/README.md) checks file list progress, finds saved uploads
  and limits the list for participants other than the creator.

## How it connects

Read the projected file list and check it against the upload events.
Return the [shared refusal](../../submission/src/refusals.ts) if access fails.
Server uses [Storage](../../storage/src/README.md) to retrieve the authorised bytes.

## How to run or test it

Follow the [caller checks](../README.md#how-to-run-or-test-it).
