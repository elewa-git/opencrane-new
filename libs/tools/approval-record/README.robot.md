# Tool approval history

[Tool approval history](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-approval-record` | [src/approval-record.ts](src/approval-record.ts) |

## Contract

- `approvalRecord` derives its result from saved events, so the record can be rebuilt from the
  authoritative log.
- `utcInstant` keeps the recorded fractional digits and leaves a value already in UTC
  unchanged.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/approval-record
nice -n 10 npx vitest run libs/tools/approval-record/test
```
