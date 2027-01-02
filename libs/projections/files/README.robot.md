# File Delivery Projection

[File Delivery Projection](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-files` | [src/files.ts](src/files.ts) |

## Contract

- The `files` projector consumes file upload and receipt events via the projection runner and
  persists rows in the projection database with `zod` validation.
- Replaying the authoritative event log rebuilds the same `listFiles` views, and this package
  only indexes reported uploads and receipts.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/files
nice -n 10 npx vitest run libs/projections/files/test
```
