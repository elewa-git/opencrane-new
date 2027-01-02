# Outbound access rules

[Outbound access rules](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-egress` | [src/egress-policy.ts](src/egress-policy.ts) |

## Contract

- `egressPolicy` rebuilds revoked rules and original receipt references only from events.
- `readEgressRule` reads the projected rule. The projection does not itself open or block a
  connection.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/egress
nice -n 10 npx vitest run libs/projections/egress/test
```
