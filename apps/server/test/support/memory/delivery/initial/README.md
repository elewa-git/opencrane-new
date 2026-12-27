# A private turn before its first input

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Server](../../../../../README.md) › [Server request and recovery tests](../../../../README.md) › [Server test fixtures](../../../README.md) › [Memory tool fixtures](../../README.md) › [Memory delivery fixtures](../README.md) › A private turn before its first input

**Checking delivery of private Memory**

Save encrypted facts and grant access → **Interrupt one step before the first input** → Check whether the text is released

Access can change in the moments before an assistant receives its first private input. This
setup creates one restricted turn with its own keys, permissions and spending account, then
lets a test change a grant, fact or key at a chosen step. A failure could mean that private
text was released after it should have been stopped, or that a valid turn was refused.

## What it is responsible for

Seed encrypted facts and grant access through the same events that the Server
reads. Leave the decision to prepare, sign or release text to the production
handlers. Close the installation after each test.

## Main files

- [Installation](installation.ts) creates the private turn and can change
  a grant, a fact or a key before release.
- [Permissions](permissions.ts) asks Server to deliver a signed input and
  measures the cost of reading permission changes.
- [Examples](examples.ts) name the expected outcomes and catalogue changes.
- [Logging](mocks.ts) keeps Memory warnings visible during testing.
- [Local services](../observation/README.md) let the tests inspect file and process use.

## How it connects

Initial delivery tests use this turn to try changes at different steps. The Server's own
code still decides whether to prepare, sign or release the text.

Use the [private key directory](../personal-memory-keys.ts) and
[initial examples](../initial-delivery-example.ts) to run the real Memory
projection in PostgreSQL. The tests can replay the NATS history independently
of the projection.

## How to run or test it

Use the [initial delivery checks](../../../../memory/delivery/initial/README.md)
with the temporary Server services.
