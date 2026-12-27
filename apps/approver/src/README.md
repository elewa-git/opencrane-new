# Private permission listener

Follow a request from the gateway to the permission checks in Models.

## What it is responsible for

Open the HTTP listener used by Agent Gateway. Close active requests when the
budget leader stops the current process. The personal approval listener can
also start independently without a budget lease.

## Main files

[main.types.ts](main.types.ts) describes which silo credentials and services the caller supplies.
[main.ts](main.ts) binds the port and returns a private address and a close function.

[Catalogue approval](permissions/catalogue.ts) checks a single page in the private
launcher. It opens no listener and accepts no tool credentials.

[Personal key approval](personal-key.ts) checks the member and the saved catalogue.
Gateway must confirm access again just before sending the credential.
The [approval listener](approval.ts) checks both steps over the same TLS
connection. Its replies never include an address or key.
[personal-main.ts](personal-main.ts) reads the [process settings](personal/README.md),
checks the event log and OpenFGA and closes active checks on shutdown.

[Website permissions](permissions/README.md) are connected only by the
Admin API tests. They do not share a listener with other approval requests.

## How it connects

The [launcher](../../../infra/dev-stack/private-services.ts) supplies the entry
point to the existing budget leader. The [handler](../../../libs/models/main/src/decision.ts)
checks requests using the credentials and writer supplied at startup.
[Agent Gateway](../../agent-gateway/README.md) supplies the permit issuer and
the operations to check public sign-in settings and request renewal.
It keeps the personal credential and profile lock private.
The separate gateway listener accepts the approved request.

## How to run or test it

Run `nice -n 10 npx vitest run apps/approver/test` from the repository root.
