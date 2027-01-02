# Personal connections technical guide

## Package contract

| Item | Value |
| --- | --- |
| Package | `@opencrane/protocol-tools-personal` |
| `.` export | [src/personal-connections.ts](src/personal-connections.ts) |
| `/types` export | [src/personal-connections.types.ts](src/personal-connections.types.ts) |
| Callers | My tools and Server |
| Source imports | `zod`, `@opencrane/events-connections/identifiers`, `@opencrane/events-connections/profiles`, `@opencrane/events-fields/ids`, `@opencrane/protocol-tools-register` |

Connection identifiers come from `@opencrane/events-connections/identifiers`. Profile choices come from `@opencrane/events-connections/profiles`. Unless stated otherwise, other identifiers use `recordIdSchema` from `@opencrane/events-fields/ids`.

## Shared values

| Export | Values |
| --- | --- |
| `MyToolStatus` | `ready`, `needs_account`, `unavailable` |
| `PersonalAuthentication` | `key`, `oauth` |
| `PersonalConnectionReason` | `connection_required`, `assistant_not_allowed`, `setup_required` |
| `PersonalOAuthOutcome` | `connected`, `unknown`, `cancelled` |
| `personalOAuthHandoffSeconds` | `600` |
| `personalOAuthHandoffMs` | `600000` |

## Tools and settings

| Schema | Contract |
| --- | --- |
| `myToolsSchema` | Strict object with `rows`. Each row requires `name`, `serverId`, `status` and `canManageConnection`. Optional fields are `connected`, `reconnect` and `setupRequired`. |
| `personalConnectionSettingsSchema` | Strict object with `serverId`, `connectionId`, non-empty `identityTool` and non-negative integer `selectionRevision`. Optional fields are `selectedProfileId`, `authentication` and up to 100 `allowedAssistantIds`. |
| `personalConnectionNeedsSchema` | Strict object with strict `rows`. Each row has `serverId`, a `name` of 1 to 200 characters and an optional `reason`. |

`setupRequired` can only be `true`, and only when `status` is `unavailable`. The tool name rule comes from `integrationRowSchema`.

## Profiles

`personalProfileMetadataSchema` is strict and has these fields.

| Field | Contract |
| --- | --- |
| `serverId`, `profileId` | Record IDs |
| `profileRevision` | Positive integer |
| `status` | `saved_unverified`, `verified` or `unavailable` |
| `generation` | Positive integer or `null` |
| `adminBlocked`, `serverAvailable` | Booleans |
| `callsAvailable` | Always `false` |
| `accountLabel` | Optional string of at most 255 characters |
| `controlRevision` | Optional non-negative integer |

`personalProfileDetailSchema` uses the same fields and strips unknown ones. `personalProfileListSchema` requires `rows`, a nullable `next` cursor and boolean `complete`. Each row adds `ownerKind: 'personal'` and boolean `selected`.

## Keys

| Schema | Contract |
| --- | --- |
| `personalKeyCommandSchema` | Strict object with `action`, `connectionId`, `changeRef`, `expectedSequence`, `expectedGeneration` and `material` |
| `pendingPersonalKeySchema` | `kind` of `key` or `selection`, `profileId` and UUID `changeRef` |
| `savedPersonalKeySchema` | `status` of `verified` or `saved_unverified`, positive integer `sequence` and string `changeRef` |
| `personalKeyChangeSchema` | `status` of `confirmed` and string `changeRef` |
| `personalKeySelectionSchema` | `status` of `selected` and string `changeRef` |

The command action is `create` or `rotate`. Both expected values are non-negative integers. Key material is 1 to 4096 printable ASCII characters with no spaces.

## Account selection

`connectionSelectionBodySchema` accepts three strict shapes. All require `connectionId`, `changeRef` and a non-negative integer `expectedSequence`.

| Choice | Additional fields |
| --- | --- |
| Personal | `action: 'select'`, `profileId`, positive integer `profileRevision`, optional `ownerKind: 'personal'`, optional `allowedAssistantIds` |
| Company | `action: 'select'`, `profileId`, positive integer `profileRevision`, required `ownerKind: 'company'` |
| Clear | `action: 'clear'` |

`connectionSelectionCommandSchema` adds a required `serverId` to each shape.

## Provider consent

| Schema | Contract |
| --- | --- |
| `personalOAuthConsentCommandSchema` | Strict object with `profileId` and `changeRef` |
| `personalOAuthConsentSchema` | Strict object with a `consentUrl` of at most 4096 characters and up to 64 `scopes`, each at most 200 characters |
| `personalOAuthCompletionSchema` | `connected` with `serverId` and `profileId`, or `unknown` or `cancelled` with no identifiers |
| `savedPersonalOAuthAttemptSchema` | A pending UUID `profileId`, or that ID with consent details and optional `chat` and `expiresAt` |

A saved chat requires `conversation`, UUID `profileId` and positive integer `expiresAt`.

## Assistant access

| Schema | Contract |
| --- | --- |
| `keyAssistantListSchema` | `rows` with `assistantId`, optional nullable `name` and boolean `canStartSession` |
| `keyAssistantReceiptSchema` | `changeRef` and positive integer `sequence` |
| `pendingKeyAssistantSchema` | `changeRef` |

## Revocation

| Schema | Contract |
| --- | --- |
| `personalRevokeChangeSchema` | `status: 'confirmed'`, `changeRef`, `action: 'revoke'` and `eventType: 'connection.revoked'` |
| `personalRevokeReceiptSchema` | `status: 'revoked'`, `changeRef` and positive integer `sequence` |
| `pendingPersonalRevokeSchema` | `profileId` and `changeRef` |

The key receipt, pending key, assistant and revocation schemas strip unknown fields.

## Types

The type-only `/types` export provides `MyTool`, `PersonalProfileMetadata`, `PersonalConnectionSettings`, `PendingPersonalKey`, `PersonalOAuthChat`, `PersonalProfileDetail`, `PersonalProfileRow` and `PersonalConnectionNeed`.

Use the `.` export for runtime schemas and shared values.

```ts
import type { PersonalProfileRow } from '@opencrane/protocol-tools-personal/types'

export function selectedProfiles(rows: PersonalProfileRow[]) {
  return rows.filter(row => row.selected)
}
```

## Limitations

- The schemas do not grant permission, make requests or store data.
- They do not compare a receipt's `changeRef` with the original request.
- They do not compare `expiresAt` with the current time.
- `consentUrl` is checked for URL format and length. Its host and scheme are not restricted.

## Verification

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-personal
```

This command checks types. Behaviour is covered by the files listed in the [test guide](test/README.md).

## Related guides

- [Package overview](README.md)
- [Source guide](src/README.md)
