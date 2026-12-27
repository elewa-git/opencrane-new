# Writer startup checks

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Budget](../README.md) › Writer startup checks

**Testing spending controls**

Start a leased writer → **Interrupt and challenge it** → Confirm limits and receipts

Spending limits must survive crashes, repeated requests and lost replies. These tests start
real writers, interrupt them and send them bad requests. A failure could mean that a refused
request changed a limit, or that a second writer could not take over correctly.

## What it is responsible for

Exercise normal shutdown, a failed replay and a service failure. Keep the
selected paying group and spending limits visible in the assertions.

## Main files

[main.test.ts](main.test.ts) checks the exact connection used under the lease.

[commands.test.ts](commands.test.ts) sends signed changes through Agent Gateway.
It checks concurrent requests, a stale revision, changed bytes, missing access,
a failed lease check and losing the first reply after a successful append.
On the installed route and the private test connection it also interrupts
the writer session during delivery, a queued write and receipt recovery.
Each refusal must leave the revision and spending limit unchanged.
The [local resolver](../../../infra/dev-stack/test/service-name.ts) points
two private Service names at the same listener. Only the expected name can
send a spending change. This test uses the writer's dedicated NATS role.
The [process fixture](writer-process.ts) starts independent writers against
one temporary database. Each uses the dedicated
[test NATS identity](../../../tests/fixtures/nats-network/test/fixture/README.md).
Interrupt a waiting process, disconnect the leader
and confirm the same signed receipt after another writer takes over.

[Settings tests](settings.test.ts) reject missing fields, an outside service
or a private token signing key before startup.

[settlement.test.ts](settlement.test.ts) checks port ownership, refusals and the
exact fields the writer receives for a saved charge or a lost Computer.
It also interrupts an incomplete request and disconnects a worker mid-charge
to check that the writer finishes before the lease is released.
[Provider reports](usage/README.md) check the identity, permit receipt,
replay after a lost reply and rejection of untrusted costs.
[Encrypted settlement](settlement/README.md) checks both service identities
and the final acknowledgement with the existing writer permissions.

## How it connects

Developers run these checks against Budget with a real PostgreSQL lease, NATS, OpenFGA and
an isolated Gateway, while the startup tests use a controlled database connection.

The startup tests use the [event store fixture](../../../tests/fixtures/nats-broker/test/testing.ts)
and a controlled database connection. The spending tests run [Budget](../src/main.ts)
under a real PostgreSQL lease with NATS, OpenFGA and an
[isolated Gateway](../../../infra/dev-stack/test/budget-command.ts).

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test` from the repository root.
