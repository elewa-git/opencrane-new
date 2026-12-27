# Website change permission transport

Read [the package guide](README.md) first.

## Private connections

Use [websiteClient and websiteHandler](src/transport.ts) for one connection
between Admin API and Agent Gateway and another between Agent Gateway and Approver.
The [test setup](../../../infra/dev-stack/test/website-permission.ts) supplies a
different authority and two distinct roles for each connection. Each
[identity](src/transport.types.ts) holds only its own private key and
certificate, its issuing authority and the peer's public certificate.
The client requires an HTTPS loopback origin with a port. Require mutual
TLS 1.3 and the expected peer's public certificate. A resumed request or a
connection using a role from a different installation must fail.

## Requests

Accept only a JSON POST to `/permissions/websites`. Check each side of the
[protocol](../../protocol/computers/destinations/README.robot.md) and reject
ambiguous or incomplete JSON. An answer must echo the exact request. Preserve
the caller's cancellation signal for the whole connection. If the caller
disconnects, stop waiting for the next service.

## Verification

The [transport tests](../../../apps/admin-api/test/website-transport.test.ts)
exercise the two distinct trust authorities, substituted replies, the wrong
installation and personal key operations. The [Admin API tests](../../../apps/admin-api/test/permission-setter.test.ts)
verify cancellation and refusal after either service stops.
