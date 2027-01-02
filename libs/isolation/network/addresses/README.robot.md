# Network addresses technical guide

Package `@opencrane/isolation-network-addresses` provides pure URL and IP range checks for outbound destinations.

## Public exports

| Subpath | Source file | Symbols |
| --- | --- | --- |
| `.` | [src/address-policy.ts](src/address-policy.ts) | `isPublicAddress`, `remoteEndpoint` |

## Contracts and inputs

```ts
export function isPublicAddress(address: McpRemoteDnsAddress): boolean
export function remoteEndpoint(value: string): URL
```

- `remoteEndpoint(value)` parses one direct HTTPS endpoint admitted by the transport and returns a `URL`.
- `isPublicAddress(address)` returns `true` when one resolver result is usable for an outbound MCP connection.
- IPv4 evaluation checks that the address avoids every non-public special-purpose range.
- IPv6 evaluation expands one valid IPv6 address into eight numeric groups and checks that it is public global unicast outside reserved subranges.

## Limitations

- Pure validation module with no DNS lookup, socket dialling, or permission checks.
- Callers must inspect every address returned by DNS before opening a connection.

## Verification

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-network-addresses
```

## Local files

- [README.md](README.md)
- [src/README.md](src/README.md)
- [src/address-policy.ts](src/address-policy.ts)
