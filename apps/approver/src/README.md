# Private permission listener

Follow a request from the gateway to the permission checks in Models.

## What it is responsible for

Open the HTTP listener used by Agent Gateway. Close active requests when the
budget leader stops the current process.

## Main files

[main.types.ts](main.types.ts) describes which silo credentials and services the caller supplies.
[main.ts](main.ts) binds the port and returns a private address and a close function.

[Personal key approval](personal-key.ts) checks the member and the saved catalogue.
Gateway must confirm access again just before sending the credential.
The [approval listener](approval.ts) checks both steps over the same TLS
connection in tests. Its replies never include an address or key.

## How it connects

The [launcher](../../../infra/dev-stack/private-services.ts) supplies the entry
point to the existing budget leader. The [handler](../../../libs/models/main/src/decision.ts)
checks requests using the credentials and writer supplied at startup.
It receives the permit issuer from [Agent Gateway](../../agent-gateway/README.md).
The separate gateway listener accepts the approved request.

## How to run or test it

Run `nice -n 10 npx vitest run apps/approver/test` from the repository root.
