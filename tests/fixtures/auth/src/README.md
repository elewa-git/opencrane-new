# Local identity provider

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Sign-in test provider](../README.md) › Local identity provider

**Testing how people sign in**

Start a fresh provider → **Exchange a login code for a token** → Redirect the user after logout

A sign-in test needs something that behaves like a real identity service at each stage. This
code issues a login code, checks that it belongs to the matching request and signs a test
identity token. It also sends the user to the requested page after logout.

## What it is responsible for

Start a fresh provider per test. Give the client a login code, check that it
belongs to the matching request and redirect to the requested page after logout.

## Main files

Tests import the local identity provider from `@opencrane/auth-fixture/provider` and its types
from `@opencrane/auth-fixture/provider-types`.

The [provider](mock-oidc-provider.ts) starts the HTTP service, publishes its
discovery document and public key, and records token requests for assertions.
The [provider options](mock-oidc-provider.types.ts) describe who signs in,
which claims are present and how discovery responds.

## How it connects

The real sign-in client finds the provider through its published addresses, while tests
choose the user and inspect the recorded token requests.

Fastify serves the local routes. The jose library signs test ID tokens.
The [shared digest](../../../../libs/events/digest/src/digest.ts) lets the
provider match the supplied verifier to the login challenge.
The [Auth client](../../../../libs/auth/oidc/src/oidc-client.ts) uses the
addresses in the discovery response.

## How to run or test it

Follow the [client checks](../README.md#how-to-run-or-test-it) from the repository root.
