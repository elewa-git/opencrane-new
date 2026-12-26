# Local identity provider

Give sign-in tests a working OpenID Connect exchange on the same machine.

## What it is responsible for

Start a fresh provider per test. Give the client a login code, check that it
belongs to the matching request and redirect to the requested page after logout.

## Main files

The [provider](mock-oidc-provider.ts) starts the HTTP service, publishes its
discovery document and public key, and records token requests for assertions.
The [provider options](mock-oidc-provider.types.ts) describe who signs in,
which claims are present and how discovery responds.

## How it connects

Fastify serves the local routes. The jose library signs test ID tokens.
The [shared digest](../../../../libs/events/digest/src/digest.ts) lets the
provider match the supplied verifier to the login challenge.
The [Auth client](../../../../libs/auth/main/src/oidc-client.ts) uses the
addresses in the discovery response.

## How to run or test it

Follow the [client checks](../README.md#how-to-run-or-test-it) from the repository root.
