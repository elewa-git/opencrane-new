# Signing a service certificate

Build the request for a single service identity.

## What it is responsible for

Choose default client extensions and a short test lifetime when the caller omits them.
Use the supplied authority and leave private key storage to the installer.

## Main files

[issue.ts](issue.ts) writes the extension file and supplies the arguments for
each signing step. [issue.types.ts](issue.types.ts) describes the caller's
launcher and per-certificate settings. [Service names](service-name.ts)
check the service and namespace before building a certificate address.
[Peer checks](peers.ts) require one valid certificate with the role and
purpose chosen by the caller. Before reading staged role files, the installer
checks their ownership, permissions, size and link count. The same reader
limits the size of each file in a mounted role, which must be read-only. [Listener addresses](address.ts) must identify
one interface on the service host.

## How it connects

[NATS setup](../../../event-store/main/src/certificates.ts) and
[Gateway setup](../../../../infra/dev-stack/key-check-certificates.ts)
call the same issuer with independent authorities.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
