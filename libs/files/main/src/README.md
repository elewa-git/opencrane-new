# File errors

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Files](../../README.md) › [Shared file refusals](../README.md) › File errors

**Explaining a failed file request**

Catch the file problem → **Choose the shared error** → Send a safe reply

A rejected file and a broken connection need different replies. This code defines the errors
that tell them apart and keeps their meaning the same wherever files are handled. Server can
then give the member a safe reason.

## What it is responsible for

Return safe reasons for invalid requests and distinguish an outage from a refusal.

## Main files

[refusals.ts](refusals.ts) defines the errors, translates invalid input and
recognises transport errors that indicate an unavailable service.

## How it connects

[Server routes](../../../../apps/server/src/files/routes.ts) check the error
class. [Submission](../../submission/src/upload.ts) can attach the reason
returned by [Inspection](../../inspection/src/inspection-refusal.ts).

### Business logic

- Invalid input is translated into a safe refusal.
- Connection errors that indicate an unavailable service are treated as an outage.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/files` from the repository root.
The [package checks](../README.md#how-to-run-or-test-it) also cover command refusals.
