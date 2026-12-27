# Integration facts technical guide

## Contract

- Package root import is `@opencrane/protocol-tools-facts`.
- Source file is `src/integration-facts.ts`.
- The only export is `integrationFactsSchema`.
- `factId`, `factDate`, `savedGrantFact` and `savedPublicationFact` are private helpers.

## Inputs

The top level is a strict object. Every field below is required unless marked optional. Nullable fields must still be present.

| Section | Fields |
| --- | --- |
| Top level | `serverId`, `loadedAt`, `installed`, `connected`, `allowedFor`, `availability` |
| `installed` | `status` is `registered`, with `eventId`, `recordedAt` and a positive integer `sequence` |
| `connected` | `status` is `unknown`, `no_account_required` or `verification_unavailable`, with nullable `accountMode`, `connectionId` and `checkedAt` |
| `allowedFor` | `basis` is `saved_grants`, with boolean `complete`, nullable non-negative integer `grantTotal`, non-negative integer `sequence`, `projection`, `iam` and up to 100 `grants` |
| `availability` | Fields from `settingsAvailabilitySchema`, plus nullable positive integer `reviewRevision`, nullable `checkedAt`, nullable `expiresAt` and `publication` |

### Saved grant

| Field | Rule |
| --- | --- |
| `granteeKind` | `member`, `team` or `assistant` |
| `granteeId`, `eventId` | `recordIdSchema` |
| `state` | `granted` or `revoked` |
| `eventTime` | ISO date and time |
| `sequence` | Positive integer |
| `iam`, `projection` | `current` or `applying` |
| `membershipStatus` | `joined`, `invited`, `departed`, `unknown` or `null` |

### Saved publication

| Field | Rule |
| --- | --- |
| `status` | `disabled`, `applying`, `unknown` or `ready` |
| `changeRef` | Optional record identifier |
| `requestedAt`, `observedAt` | Optional ISO dates and times |
| `generation` | Optional positive integer |
| `recordDigest` | Optional string of 64 lowercase hexadecimal characters |
| `stage` | Optional `read`, `preparation`, `observation` or `receipt` |
| `reason` | Optional `unavailable`, `not_prepared`, `not_current`, `deadline` or `not_observed` |

Dates use `z.iso.datetime({ offset: true })`, so UTC and explicit offsets are accepted.

## Dependencies

| Import | Used for |
| --- | --- |
| `@opencrane/events-fields/ids` | Record identifiers |
| `@opencrane/events-grants/changes` | Grant states |
| `@opencrane/events-grants/recipients` | Recipient kinds |
| `@opencrane/events-tools-catalogue/modes` | Account modes |
| `@opencrane/protocol-record-receipts/progress` | Progress states via `projectionState` |
| `@opencrane/protocol-tools-register/availability` | Base availability fields |
| `@opencrane/protocol-tools-access/membership` | Membership status |
| `@opencrane/protocol-tools-publication` | Publication result via `PublicationResult` |
| `zod` | Schema construction and parsing |

## Callers

- `libs/tools/catalogue/access/src/facts.ts` parses its response, derives the publication type and reuses the publication fields through `strip()`.
- `apps/server/test/tools/integrations/integration-facts.test.ts` checks server responses.

## Limitations

- The schema checks shape and values. It performs no reads, writes or permission checks.
- It does not compare `grantTotal` or `complete` with the length of `grants`.
- It does not check that dates are in order or that related identifiers agree.
- Publication details such as `stage` and `reason` are optional for every publication status.
- `installed`, `connected`, `allowedFor`, saved grants and `publication` refuse unknown fields. Extra fields directly inside `availability` follow the rule set by `settingsAvailabilitySchema`.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/protocol/tools/facts
```

The Vitest cases are in `test/integration-facts.test.ts`.
