# Remote HTTPS technical guide

Package `@opencrane/isolation-network-https` resolves and pins a public address and sends one bounded HTTPS POST request while verifying the TLS certificate against the original hostname.

## Public exports

| Subpath | Source file | Symbols |
| --- | --- | --- |
| `.` | [src/remote-https.ts](src/remote-https.ts) | `prepareRemote`, `exchangeRemote` |
| `/types` | [src/remote-https.types.ts](src/remote-https.types.ts) | `RemoteSendDeadline`, `RemoteNetwork`, `RemoteReply`, `RemotePost`, `RemoteResponseChecks` |

## Contracts and inputs

```ts
export async function prepareRemote(locator: string, network: RemoteNetwork, signal: AbortSignal)
export function exchangeRemote(...)
```

- `prepareRemote` checks every address returned by the caller's resolver before selecting one public address, and stops waiting for DNS when `signal` aborts.
- `exchangeRemote` sends one POST to the previously checked address via Node's HTTPS lookup callback while verifying the TLS certificate against the original hostname.
- `RemoteNetwork` supplies the caller's resolver, HTTPS connection settings, and separate limits for starting a protected request and receiving its reply.
- `RemoteSendDeadline` stops a pending TLS handshake when either the permission or the saved review expires, while allowing a reply to an already sent request to continue.
- `RemotePost` carries the caller's encoded body alongside HTTP headers prepared for those exact bytes.
- `RemoteReply` (const value and union type `typeof RemoteReply[keyof typeof RemoteReply]`) selects how a successful HTTPS reply is validated and what a refusal reports. The reply mode defaults to JSON, and callers set `replyType` when default JSON checks do not apply.
- `RemoteResponseChecks` bounds what the caller accepts from the remote site after sending the request.
- Callers import `RemoteRefusal` from `@opencrane/events-egress` and its type from `@opencrane/events-egress/types`.

## Limitations

- Handles a single POST request per exchange.
- Keeps the protected POST body out of the TLS buffer until peer authentication completes in time.
- Reports cancellation without copying private reasons from the caller's `AbortSignal`.
- Leaves permission evaluation and connection lifecycle decisions outside the package.

## Verification

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-network-https
```

## Local files

- [README.md](README.md)
- [src/README.md](src/README.md)
- [src/remote-https.ts](src/remote-https.ts)
- [src/remote-https.types.ts](src/remote-https.types.ts)
- [../addresses/README.robot.md](../addresses/README.robot.md)
