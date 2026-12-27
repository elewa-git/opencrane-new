# Approver

## What this is

Private permission checks for Agent Gateway. Approver checks whether an agent
may do the requested work for a member. Before Gateway sends a personal key,
Approver checks that the member still has access to the saved connection.

## Where it fits

The [current launcher](../../infra/dev-stack/private-services.ts) checks ordinary
tool permits in the same process as the budget writer. [Models](../../libs/models/main/README.md)
checks permissions and spending. The [budget leader](../server/src/models-main.ts)
supplies the writer and starts the gateway after the listener is ready.

The [personal approval process](src/personal-main.ts) has a
[private Service](../../infra/package/chart/templates/approver.yaml) in the package.
[Authz](../../libs/authz/settings/README.md) checks which permission store to use.
The service needs read access to the event log and that store. It holds no budget
lease and accepts only personal connection references. Compose keeps this check local.

```mermaid
flowchart LR
  gateway["Agent Gateway"] -->|Request permission| listener["Shared Approver"]
  listener -->|Check personal sign-in and issue a permit| gateway
  listener -->|Check the turn and policy| handler["Models"]
  handler -->|Check available funds| writer["Budget writer"]
  gateway ---|Personal reference over mutual TLS| personal["Standalone Approver"]
  gateway -->|Catalogue page| website["Read-only checks"]
  gateway -.->|Website change in tests| website
  website -->|Check membership| rights
  website -->|Read registration, policy or role| events
  personal -->|Read registration| events["NATS JetStream"]
  personal -->|Check access| rights["OpenFGA"]
```

Server sends [signed commands](../agent-gateway/src/commands/README.md)
to Agent Gateway. Approver rejects those paths. Ops sends saved event references
to Budget and Agent Gateway. The [deployment plan](../../ARCHITECTURE.md#application-responsibilities)
keeps policy changes with Admin API. The gateway and Approver
still need to handle single-use permissions across replicas before that split.

[Catalogue approval](src/permissions/catalogue.ts) checks one remote read in the
shared private process. Gateway sends the saved registration and revision for
each page. Replacing the registration or changing the policy stops the current
listing. No address, cursor or credential is required.

[Website approval](src/permissions/README.md) checks the saved role and current
permission of an administrator. Only tests connect this operation to Gateway.
The [test listener](src/permissions/website-listener.ts) accepts only Gateway
and cannot save a website policy.

## What it is responsible for

For an ordinary tool call, check that the selected account still belongs to the
member and that this assistant can use it. Ask Gateway for public sign-in
settings and, when needed, a renewal. Gateway keeps the personal key and the
database connection used to lock that profile during delivery.

For a [personal key check](src/personal-key.ts), read the saved registration
and the member's grant. A change to the registration or an access grant during
address lookup cancels the check, even if someone restores the previous setting.
Return only the approved destination, tool, catalogue
digest and a way to confirm access. The key stays with Gateway.
The [separate listener](src/approval.ts) accepts a Gateway certificate
over a private TLS connection. It returns a digest of the saved destination
and review so Gateway must read the address from the same registration.

In the shared process, open the loopback port, install the [request handler](../../libs/models/main/src/decision.ts)
and close connections during shutdown. The caller supplies the existing
writer. Starting another writer could allow two charges for the same request.
An approved tool request goes back to [Agent Gateway](../agent-gateway/README.md).
Approver has no route for using the permit.

## Processes it handles

1. In the independent process, verify the installation settings and read both stores.
2. Accept the Gateway certificate and check the saved reference and the member's access.
3. Confirm the same request after Gateway looks up the address. Close unfinished
   checks on shutdown. Gateway must start again if it loses the connection.

## How to run or test it

Start the [development stack](../../infra/dev-stack/README.md) for the whole
service. With the [standalone settings](README.robot.md#standalone-process)
and a test installation, run `node --experimental-strip-types apps/approver/src/personal-main.ts`.
The process tests need Docker for OpenFGA and a disposable event log.

```sh
nice -n 10 npm run typecheck -w apps/approver
nice -n 10 npx vitest run --maxWorkers=1 apps/approver/test
```

## Folders

- [Private listener](src/README.md)
- [Socket tests](test/README.md)

## Where to read more

See the [listener contract](README.robot.md) and the
[permission checks](../../libs/models/main/src/admission/README.md).
