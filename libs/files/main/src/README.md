# File errors

Keep the meaning of a file error consistent across routes and storage clients.

## What it is responsible for

Return safe reasons for invalid requests and distinguish an outage from a refusal.

## Main files

[refusals.ts](refusals.ts) defines the errors, translates invalid input and
recognises transport errors that indicate an unavailable service.

## How it connects

[Server routes](../../../../apps/server/src/files/routes.ts) check the error
class. [Submission](../../submission/src/upload.ts) can attach the reason
returned by [Inspection](../../inspection/src/inspection-refusal.ts).

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/files` from the repository root.
The [package checks](../README.md#how-to-run-or-test-it) also cover command refusals.
