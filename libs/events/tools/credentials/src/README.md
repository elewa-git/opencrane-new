# Tool credential checks

The installer and the reader of a saved tool decision need different evidence.

## What it is responsible for

Check the declared startup requirements and the account details saved for
a call. Neither schema loads a credential or contacts a tool.

## Main files

- [startup-credentials.ts](startup-credentials.ts) checks delivery and renewal.
- [credential-release.ts](credential-release.ts) distinguishes personal and company calls.
- [credential-values.ts](credential-values.ts) names the stored choices and refusal reasons.
- [credentials.types.ts](credentials.types.ts) derives the checked records for callers.

## How it connects

[Tools](../../../../tools/credentials/startup/src/startup-credentials.ts) checks the image before
startup. [Models](../../../../models/main/src/credential-broker.ts) confirms access to
the specific account and request. The [request reference](../../../fields/src/fields.ts)
uses the same format as the event envelope.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-tools-credentials`
at the repository root. The [package guide](../README.md) lists the worker and replay tests.
