# Tool policy technical guide

## Contract

The package root import is `@opencrane/protocol-tools-policy`. The source file is `src/integrations.ts`.

| Export | Purpose |
| --- | --- |
| `toolPolicySchema` | Checks a saved server policy |
| `ToolPolicy` | Output type inferred from `toolPolicySchema` |
| `ToolModeCommand` | Type for a request to change one tool's mode |
| `toolPolicyReplySchema` | Checks the outer save reply |
| `readSavedToolPolicy` | Returns the checked policy from an appended reply |

`freeOfCharge`, `suggestedMode` and `policyTool` are private helpers.

## Policy inputs

| Field | Rule |
| --- | --- |
| `silo`, `serverId` | Nullable strings, default `null` |
| `connectionId` | Required nullable string |
| `accountMode` | Required nullable account mode |
| `identityTool` | Optional string of 1 to 128 characters |
| `startupReviewRequired`, `rejected`, `driftHeld` | Optional booleans |
| `published` | Required boolean |
| `reviewRevision`, `publicationRevision` | Optional positive integers |
| `publication` | Optional `mcpPublicationIntentDataSchema` value |
| `hostedRun` | Optional field shape from `mcpServerDiscoveredDataSchema` |
| `admissionExpiresAt` | Optional ISO date and time |
| `configurationObservation` | Optional `mcpConfigurationObservationSchema` value |
| `sequence` | Required non-negative integer |
| `policyRevision` | Non-negative integer, default `0` |
| `catalogue`, `previousCatalogue` | Nullable discovered server data, default `null` |
| `checkedAt`, `expiresAt` | Nullable ISO dates and times, default `null` |
| `tools` | Required array of policy tools |

Policy dates use `z.iso.datetime()` with its default options, so they must be in UTC with a `Z` suffix.

### Policy tool

| Field | Rule |
| --- | --- |
| `name`, `revision` | Required strings |
| `reviewed`, `readOnly` | Required booleans |
| `costCents` | Optional, must be `0` |
| `mode` | `allow`, `ask` or `block` |
| `suggestion` | `allow` or `ask` |

## Mode command

`ToolModeCommand` contains `commandId`, nullable `connectionId`, `toolName`, `toolRevision`, `mode` and `expectedSequence`. It is a TypeScript type and has no runtime check in this package.

## Save reply

`toolPolicyReplySchema` requires a string `status` and accepts an optional object in `policy`. It leaves the policy's fields unchecked.

`readSavedToolPolicy` applies these rules in order.

1. A missing policy, or a status refused by `appendReceiptSchema.shape.status`, throws `The save reply did not include a policy`. The same message covers both cases.
2. The policy is parsed with `toolPolicySchema`. Invalid fields cause a Zod error.
3. The parsed policy is returned.

The tests use `appended` as the accepted status.

## Dependencies

| Import | Used for |
| --- | --- |
| `@opencrane/events-tools-gateway` | Configuration observations |
| `@opencrane/events-tools-catalogue` | Discovered server data |
| `@opencrane/events-tools-catalogue/modes` | Tool and account modes |
| `@opencrane/events-tools-catalogue/publication` | Publication intent |
| `@opencrane/protocol-record-receipts` | Append status |
| `zod` | Schema construction and parsing |

## Callers

- `libs/projections/main/src/tool-policy.ts`, `mcp-catalogue.ts`, `publication-status.ts` and `pg.ts` parse policies.
- `apps/server/src/overview/routes.ts` checks recorded policies with `safeParse`.
- `libs/tools/catalogue/src/facts.ts` uses the `ToolPolicy` type.
- Server integration tests and the tool publication tests also use the schema.

## Limitations

- Policy, tool and reply objects drop unknown fields during parsing. Nested imported schemas apply their own rules.
- The package performs no storage, access control or sequence conflict handling.
- It does not check whether dates have passed or whether tool names are unique.
- `integrationFactsSchema` belongs to `@opencrane/protocol-tools-facts`. `hostedAdmissionSchema` is also outside this package.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/protocol/tools/policy
```

The Vitest cases are in `test/tool-policy-reply.test.ts`.
