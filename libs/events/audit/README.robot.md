# Audit event records

[Audit event records](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/events-audit` | [src/audit-events.ts](src/audit-events.ts) |

## Contract

- `auditEvents` is the only public export and builds on the shared event definitions, egress
  observations and tool credential release records.
- Registry examples supply valid fixture data for each event, so a maintainer changing a
  definition should keep its example valid.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/events/audit
```
