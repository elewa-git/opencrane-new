# Admin API listener contract

## Inputs and lifetime

Call [startAdminApi](src/permission-setter/listener.ts) with
[AdminSettings](src/permission-setter/listener.types.ts). Supply Auth's configuration
for the organisation and People's `GroupOptions` for a single silo. The caller owns
the event store, projection database and membership feed. Keep them open until
`close()` resolves. The listener never starts a worker or an agent.

An empty organisation, empty silo or mismatched binding rejects startup.
Fastify binds to `127.0.0.1`. Port zero selects an unused port. A bind error
rejects startup. The returned `url` identifies this instance only.

## Requests

Register the ten [permission routes](../../libs/admin/requests/README.robot.md)
through [Admin permissions](../../libs/admin/permissions/README.robot.md).
When `readOnly` is true, reject changes before parsing the request body.
Allow GET and HEAD to proceed to the usual session and authority checks.
An existing cookie grants no right to bypass a saved demotion.

## Deployment

The local listener uses the same policy operations as Server. Installed ingress
still reaches Server. Keep the separate listener off public ingress until the
[deployment checks](../../docs/architecture/migration-plan.md#cross-replica-checks)
cover independent processes and permission checks through Agent Gateway.

## Verification

Run the [package commands](README.md#how-to-run-or-test-it).
The [socket test](test/permission-setter.test.ts) uses three listeners in one process.
It exercises one saved command on two addresses, read-only recovery and a stale
OpenFGA assignment after a role change in JetStream.
