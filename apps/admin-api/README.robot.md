# Admin API process and listener

## Process settings

Run `npm start -w apps/admin-api` with the [Auth configuration](../../libs/auth/main/README.robot.md)
and [Event Store client settings](../../libs/event-store/main/README.robot.md) for one silo.
The process opens the existing JetStream stream. It never provisions a stream or
creates database tables.

| Setting | Contract |
| --- | --- |
| `OIDC_EXPECTED_ORG_ID` | Required for all installations. Use the same organisation, cookie settings and redirect URI as Server. |
| `SILO_ID` | Identifies the installation that owns the events and member rows. |
| `OPENFGA_API_URL`, `OPENFGA_STORE_ID`, `OPENFGA_MODEL_ID` | Select the existing authorisation service, store and model for that silo. |
| `DATABASE_URL` | PostgreSQL connection for the member feed and projected reads. |
| `ADMIN_API_POD_IP` | Optional single IP from the Pod. Omit for loopback. Wildcards, hostnames and zone identifiers stop startup. |
| `PORT` | Required decimal port from 0 to 65535. Zero selects a free port. |
| `PILOT_RESTORE_READ_ONLY` | Set to `true` to block writes. Omission or `false` enables authorised changes. Other values stop startup. |

At info level the ready log includes `adminPort`. On SIGINT or SIGTERM, let
Fastify drain active requests before closing the membership feed, projection
pool and event connection. A startup or shutdown failure sets a non-zero exit code.

## Inputs and lifetime

Call [startAdminApi](src/permission-setter/listener.ts) with
[AdminSettings](src/permission-setter/listener.types.ts). Supply Auth's configuration
for the organisation and People's `GroupOptions` for a single silo. The caller owns
the event store, projection database and membership feed. Keep them open until
`close()` resolves. The listener never starts a worker or an agent.

An empty organisation, empty silo or mismatched binding rejects startup.
Fastify binds to the supplied address or `127.0.0.1`. Port zero selects an unused port. A bind error
rejects startup. The returned `url` identifies this instance only.

## Requests

Register the ten [permission routes](../../libs/admin/requests/README.robot.md)
through [Admin permissions](../../libs/admin/permissions/README.robot.md).
When `readOnly` is true, reject changes before parsing the request body.
Allow GET and HEAD to proceed to the usual session and authority checks.
An existing cookie grants no right to bypass a saved demotion.

## Website permission tests

Use `startCheckedAdminApi` only with a [Gateway operation](../../infra/dev-stack/test/website-permission.ts)
on a disposable installation. It requires a check before saving or confirming a
website change. Session, origin, member and recovery checks still apply. A denial
returns 403. An invalid reply, outage or expiry returns 503. None can trigger a
local retry. The executable continues to call `startAdminApi`. No other setting
changes its behaviour.

[startWebsiteAdminApi](src/permission-setter/website-client.ts) requires Admin API's
own identity, the expected Gateway certificate and a non-zero port. The
optional installation namespace selects `agent-gateway.<namespace>.svc`.
Check these settings before opening the listener. Only the tests supply them.

The [HTTPS fixture](../../libs/computers/website-permissions/README.md) uses
one authority for Admin API and Gateway, and another for Gateway and Approver.
Each connection must present the pinned role certificate. The original write
deadline includes both requests. Disconnecting Admin API stops Gateway's
outstanding request. The fixture generates the four identities locally,
checks each [isolated mount](../../libs/computers/website-permissions/README.robot.md#loading-a-mounted-role)
and removes the files before opening either port. Only Admin API uses the NATS
command identity. The tests confirm that NATS rejects a website event from
the projection identity and that losing that reader blocks an approved replay.
The saved demotion still takes effect before OpenFGA catches up.

## Deployment

The [chart](../../infra/package/chart/templates/admin-api.yaml) runs the listener
on its Pod IP at port 8080. `adminApi.replicas` is independent of Server.
Only Web Pods in this namespace can reach the Service. The scheduled backup
pauses every replica and restores the saved count. Updates and recovery hold all
setters at zero until the hold ends. Installed requests still reach Server. Keep the separate listener off public ingress until the
[deployment checks](../../docs/architecture/migration-plan.md#cross-replica-checks)
cover independent processes and permission checks through Agent Gateway.

## Verification

Run the [package commands](README.md#how-to-run-or-test-it).
The [socket tests](test/permission-setter.test.ts) use three listeners in one process
to exercise a repeated command and a stale OpenFGA assignment. They also start
the [executable](src/main.ts) as a child process, record a setting using the
rebuilt membership tables and restart with writes blocked.
