# Certificate request contract

## Callers and inputs

Import `issueCertificate` from `@opencrane/secrets-certificates/issue`.
[The types](src/issue.types.ts) describe the asynchronous launcher and signing
settings. Supply an existing private directory with `ca.key` and `ca.crt`.
Only use a trusted filename stem and a subject from the installer.
Choose the extensions required for the peer. Omitting the options gives a
client certificate for one day.

## Service names

Import `privateServiceName` from `@opencrane/secrets-certificates/service-name`.
The domain supplies a service label, its installation namespace and the
public refusal text. Accept only single DNS labels of one to 63 characters.
Use lower-case ASCII letters, digits and internal hyphens. The result is
`<service>.<namespace>.svc`. Both peers use this exact name.

## Listener addresses

Use [serviceAddress](src/address.ts) from `@opencrane/secrets-certificates/address`
to check one IPv4 or IPv6 address. Reject zone identifiers, DNS names and
wildcards, including IPv4 wildcards written as IPv6. Each service owns
its default address and public error messages.

## Role certificates

Import [certificate and correctPeer](src/peers.ts) from
`@opencrane/secrets-certificates/peers`. Require a single PEM certificate
with the expected subject and current validity dates. Check the leaf for
one permitted purpose, either client or listener authentication.
[Budget](../../budgets/commands/README.robot.md) and
[website permissions](../../computers/website-permissions/README.robot.md)
use these checks with their own roles. Each service must check its issuing authority,
match its private key and verify the listener's address.

## Installer files

[readStagedPem](src/peers.ts) opens a role file without following a symlink.
The file must be regular, owned by the current user, have one link, mode
`0600` and size at most 16 KiB. Close the descriptor on success and refusal.
Use `singlePrivateKey` to reject an appended key or trailing bytes.

## Reading an immutable role

[mountedPeerFiles](src/peers.ts) reads a Kubernetes Secret from an absolute
directory. Its `..data` link must resolve to one directory immediately below
the mount. The only files are `ca.crt`, `tls.crt`, `tls.key` and `peer.crt`.
Require each link to point to its namesake through `..data`. Read the four files
from the same directory and check that the link still names that directory.
Reject extra files, shared files, oversized files and trailing key data.

Each target must be a regular file with one link and mode `0440`. The owner
is root or the current user. The service must belong to the file's group.
These rules apply to read-only mounts. The installer's staged files still
require private access. The caller must check the issuer, host and both
roles before opening a connection. Only the
[website tests](../../../apps/admin-api/test/website-transport.test.ts)
supply these mounts.

## Files and failures

[The issuer](src/issue.ts) resolves the directory before passing paths to
the launcher. It creates the named key and request, writes the extension file
and asks the launcher to sign the certificate. Allow the launcher to create
a serial file. Reject on file or process failure. The caller owns incomplete
files and must verify the resulting roles before distributing credentials.

[Event Store](../../event-store/nats/identity/src/certificates.ts) selects the NATS
subjects. [Gateway setup](../../../infra/dev-stack/key-check-certificates.ts)
keeps its authority separate. [Ops](../../../apps/ops/src/provisioning/openssl.ts)
owns production process execution. Tests can supply an isolated launcher.

## Verification

Run the [setup tests](../../../infra/dev-stack/key-check-certificates.test.ts)
and the certificate issuer case in the [package tests](../../../infra/package/chart.test.mjs).
The [cluster tests](../../../tests/integration/event-store/cluster/test/cluster-routes.test.ts) cover
valid and refused peers with a disposable database.
