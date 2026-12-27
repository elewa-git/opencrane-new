# Website change permission transport

Read [the package guide](README.md) first.

## Private connections

Use [websiteClient and websiteHandler](src/transport.ts) for one connection
between Admin API and Agent Gateway and another between Agent Gateway and Approver.
The [test setup](../../../infra/dev-stack/test/website-permission.ts) supplies a
different authority and two distinct roles for each connection. Each
[identity](src/transport.types.ts) holds only its own private key and
certificate, its issuing authority and the peer's public certificate.
A local test uses exactly the HTTPS loopback origin with a port. Require mutual
TLS 1.3 and the expected peer's public certificate. A resumed request or a
connection using a role from a different installation must fail.

## Service roles

[WebsiteRole](src/roles.ts) gives Admin API and the Gateway listener separate
certificate names. Gateway uses a different certificate again when contacting
Approver. The fixture deliberately uses issuers named `opencrane-test-website-request`
and `opencrane-test-website-approval`. The service names are public.
No production installation trusts either test authority.

## Installation addresses

Use `websiteAddress` from `@opencrane/computers-website-permissions/settings`.
Pass the fixed [service role](src/roles.ts) and one installation namespace.
Use `agent-gateway.<namespace>.svc` or `approver.<namespace>.svc`.
Require a single DNS name on the listener certificate. Do not allow a wildcard,
additional names or an IP address. If the namespace is absent, require a
loopback certificate with the selected service name. An empty or malformed
namespace is an error. Require the exact HTTPS origin and a non-zero port.
No paths, URL parameters, redirects or fallback addresses are allowed.

## Before opening a socket

Pass the target service to `websiteClient` and `websiteHandler`. The
[identity checks](src/settings.ts) require two distinct leaf keys and current
certificates, each with the expected subject and exactly one TLS purpose.
Check both signatures against the local authority and match the private key
to the local role. Reject additional certificates and do not open a listener
when a check fails. The application supplies the socket and uses the returned
`handle` and `tls` options together.

## Requests

Accept only a JSON POST to `/permissions/websites`. Check each side of the
[protocol](../../protocol/computers/destinations/README.robot.md) and reject
ambiguous or incomplete JSON. An answer must echo the exact request. Preserve
the caller's cancellation signal for the whole connection. If the caller
disconnects, stop waiting for the next service.

## Verification

The [transport tests](../../../apps/admin-api/test/website-transport.test.ts)
exercise the two distinct trust authorities, substituted replies, the wrong
installation and personal key operations. Even another valid leaf under
the same authority with the same subject cannot replace a peer. The tests also
refuse two TLS purposes on one certificate, a wildcard and extra service
or loopback addresses. The [Admin API tests](../../../apps/admin-api/test/permission-setter.test.ts)
verify cancellation and refusal after either service stops.
