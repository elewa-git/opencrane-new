# Remote HTTPS requests

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Isolation](../../README.md) › [Network checks](../README.md) › Remote HTTPS requests

Approve a remote service -> **Resolve, pin, and send one HTTPS POST** -> Process the validated reply

## What this is

Making an HTTPS request by hostname alone allows DNS rebinding between validation and connection, and leaves callers exposed to slow handshakes or oversized replies. `@opencrane/isolation-network-https` resolves and checks every IP address for an approved site, pins one verified public address, verifies the TLS certificate against the original hostname, and enforces request and reply limits.

Tool accounts and catalogue discovery call this package during sign-in and tool description fetches, receiving a validated response or a controlled refusal while retaining control over permission rules and deadlines.

## Where it fits

```mermaid
flowchart LR
  Accounts["Tool accounts"] -.-> Https["@opencrane/isolation-network-https"]
  Catalogue["Catalogue discovery"] -.-> Https
  Https -.-> Addr["@opencrane/isolation-network-addresses"]
  Https -.-> Events["@opencrane/events-egress"]
  Accounts -->|prepareRemote and exchangeRemote| Https
  Catalogue -->|prepareRemote and exchangeRemote| Https
  Https -->|check URL and public IPs| Addr
  Https -->|report RemoteRefusal| Events
```

### Business logic

Every DNS answer returned for the site must pass public address checks before one address is pinned for the request. A protected POST stays out of the TLS buffer until the peer authenticates within the send deadline, and a caller can stop a pending handshake when a permission or saved review expires while allowing a reply to an already sent request to finish. Reply validation defaults to JSON unless the caller selects another `replyType`.

```mermaid
flowchart TD
  Prep["prepareRemote called"] --> Dns{"DNS resolves before signal aborts"}
  Dns -->|No| Cancel["Stop waiting and report neutral cancellation"]
  Dns -->|Yes| AllPub{"Every resolved IP is public"}
  AllPub -->|No| RefuseDns["Refuse connection"]
  AllPub -->|Yes| Pin["Pin one checked public address"]
  Pin --> Exch["exchangeRemote starts TLS to pinned IP with original hostname"]
  Exch --> Auth{"Peer authenticated before send deadline"}
  Auth -->|No| AbortHs["Stop pending handshake"]
  Auth -->|Yes| Send["Send encoded POST body and headers"]
  Send --> Reply{"Reply passes replyType and RemoteResponseChecks"}
  Reply -->|Yes| Done["Return validated reply"]
  Reply -->|No| RefuseReply["Report refusal"]
```

## What it is responsible for

- Resolving all DNS addresses for an approved locator and selecting one verified public address via `prepareRemote`.
- Carrying the pinned address into Node's HTTPS lookup callback while verifying the TLS certificate against the original hostname via `exchangeRemote`.
- Holding a protected POST body out of the TLS buffer until the peer is authenticated within the send deadline.
- Applying separate limits for starting a protected request and receiving its reply, with JSON validation as the default reply mode.
- Reporting cancellation cleanly while keeping private caller cancellation reasons out of errors.
- Leaving permission decisions and overall service lifecycle to the caller.

## Processes it handles

1. Remote preparation resolves the site through the caller's `RemoteNetwork`, aborts DNS waits if the caller cancels, and checks every returned address before pinning one.
2. Protected exchange opens TLS to the pinned IP, checks the certificate against the original hostname, enforces `RemoteSendDeadline` during the handshake, writes the exact `RemotePost` bytes and headers, and checks the reply against `RemoteResponseChecks` and `RemoteReply`.

## How to run or test it

Run the package typecheck from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-network-https
```

## Where to read more

- [Technical guide](README.robot.md) for exported functions, types, and contracts.
- [Source folder guide](src/README.md) for [remote-https.ts](src/remote-https.ts) and [remote-https.types.ts](src/remote-https.types.ts).
- [Network addresses](../addresses/README.md) for the underlying URL and public IP checks.
- [Network checks](../README.md) for the parent network folder.
