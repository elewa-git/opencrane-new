# Network checks

These checks keep outgoing connections on the approved site and a public network address.

## What it is responsible for

Check the supplied address and the start of the encrypted connection.
Leave permission decisions and the lifetime of the connection to the caller.

## Main files

- [address-policy.ts](address-policy.ts) checks HTTPS addresses and public network ranges.
- [remote-https.ts](remote-https.ts) keeps the checked address and verifies the original site name.
  [Network settings](remote-https.types.ts) describe the resolver and separate limits
  for starting a protected request and receiving its reply. A caller can also
  stop a pending handshake without cancelling a reply to a request already sent.
- [egress-client-hello.ts](egress-client-hello.ts) checks the name in the first TLS message.
- [egress-domains.ts](egress-domains.ts) reads the saved list of web domains for one silo.
- [egress-guard.ts](egress-guard.ts) checks each address and connects to the first one.

## How it connects

[Models](../../../../models/README.md) provides the approved destination.
[Tool accounts](../../../../tools/accounts/README.md) and [catalogue discovery](../../../../tools/catalogue/README.md)
use the same HTTPS client for sign-in and tool descriptions.
The [admin page](../../../../admin/permissions/src/egress/README.md) reads and saves
the allowed domains. Both the gateway and the admin page use the same reader.
Server also checks addresses during tool setup.

## How to run or test it

Run the connection tests from the repository root with local sockets available.

```sh
nice -n 10 npx vitest run libs/models/main/test/egress-guard.test.ts
```
