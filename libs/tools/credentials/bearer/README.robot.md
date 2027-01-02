# Personal key connections

[Personal key connections](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-credentials-bearer` | [src/bearer-connections.ts](src/bearer-connections.ts) |

## Contract

- `saveBearerConnection` stages the credential outside the append-only command, then verifies
  the key and records its reference under the profile lock.
- `eligibleConnectionServer` keeps the exact revision of the published registration.
  `identityTarget` lets both peers recognise the same saved review without sending a
  destination.
- `changePersonalConnection` records invalidation only. Cleanup of stored material is a
  separate responsibility.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/bearer
```
