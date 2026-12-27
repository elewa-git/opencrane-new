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

## Loading a mounted role

[mountedWebsiteIdentity](src/settings.ts) requires one role, its fixed
service and a directory containing only that role's
[projected files](../../secrets/certificates/README.robot.md#reading-an-immutable-role).
Check the public certificate of the opposite role, the local key, both
purposes, the issuer and the listener name. A missing file cannot select a
different identity. Tests create four separate disposable mounts and remove
all of them before serving a request. An installed release would also need
to pin the chosen authorities and certificates. No installed service loads these files.

## Before opening a socket

Use [configuredWebsiteClient or configuredWebsiteListener](src/configuration.ts)
with the service role, credentials and port. Only a listener may use port
zero to select a free port. HTTPS removes port 443 from an origin, so
both ends require a different port. A namespace requires a single listener IP.
Omit both for a loopback test. The caller never supplies a URL.
Gateway checks for different certificate authorities and private keys
on its two connections before accepting traffic.

Both paths give the target service to `websiteClient` or `websiteHandler`. The
[identity checks](src/settings.ts) require two distinct leaf keys and current
certificates, each with the expected subject and exactly one TLS purpose.
Check both signatures against the local authority and match the private key
to the local role. Reject additional certificates and do not open a listener
when a check fails. Each application creates its own HTTPS server from
`options` and `receive`. Call `boundWebsiteListener` immediately after
asking the server to listen. Require a client certificate, accept one
request per socket and close uncompleted TLS handshakes during shutdown.
The 15-second handshake and upload limits do not extend the original
write deadline.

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
