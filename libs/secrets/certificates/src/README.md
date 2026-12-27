# Signing a service certificate

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Secrets](../../README.md) › [Private service certificates](../README.md) › Signing a service certificate

**Setting up private services**

Prepare the signing authority → **Sign one service certificate** → Check the staged files

Each private service needs its own certificate before others can recognise it. This code
builds the signing request for one service, using the authority supplied by the installer.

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

NATS setup and Gateway setup call the same issuer with independent authorities, and the
installer keeps the resulting private keys.

[NATS setup](../../../event-store/nats/identity/src/certificates.ts) and
[Gateway setup](../../../../infra/dev-stack/key-check-certificates.ts)
call the same issuer with independent authorities.

### Business logic

```mermaid
flowchart TD
  decision{"Staged file checks pass?"} -->|Yes| yesPath["Read the role files"]
  decision -->|No| noPath["Refuse the files"]
```

- A certificate gets client settings and a short test lifetime when the caller leaves those
  choices out.
- A peer must present one valid certificate with the expected role and purpose.
- Staged role files are read only after their ownership, permissions, size and link count
  pass.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
