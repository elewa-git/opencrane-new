# Member access review

[Member access review](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/people-inventory` | [src/inventory.ts](src/inventory.ts) |
| `@opencrane/people-inventory/membership-progress` | [src/membership-progress.ts](src/membership-progress.ts) |
| `@opencrane/people-inventory/counts` | [src/read-counts.ts](src/read-counts.ts) |

## Contract

- `memberInventory` checks each indexed reference against the event stream, which remains the
  authoritative record.
- `memberCounts` separates a known zero from a total awaiting confirmation and withholds totals
  when membership history exceeds the review limit.
- `readMembershipProgress` loads the owning receipts only, so the calling route must still make
  the final access check.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/people/inventory
```
