# Consent for a personal account

## Selection

Import the [checks](src/personal-key-consent.ts) from
`@opencrane/tools-credentials-consent`. Pass the selected
[profile](../../../events/connections/main/src/profiles.ts) to `savedAssistantConsent`.
Return `allowedAssistantIds` only for a selected personal profile with an explicit list.
Keep an empty array. A cleared selection, a company account and an absent list return
no field. The caller must still require a selected personal account before use.

## Assistant access

`assistantMayUsePersonalKey` matches the requested assistant against the saved list.
Only an absent list permits the older ownership check. Use the first
`assistant.created` record. Require a valid creation, the requested assistant ID,
a personal assistant and the same owner as the selected account.

`readPersonalKeyAssistant` reads the summary for `assistant-<assistantId>` using
the caller's deadline and silo. Keep the summary name `personal-key-assistant-creation`
and its limit of 64 entries. Return a copy so callers cannot alter the saved array.
[Offers](../../offers/README.robot.md) and the
[call context](../../../models/decisions/personal-tools/src/personal-tool-context.ts) use the same summary.

## Checks

The [consent test](../../../../apps/server/test/connections/credentials/personal-key-consent.test.ts)
uses a published tool, an active member and the saved selection. It compares the original
event after access changes and checks the profile revisions on the signed turn.
The [broker tests](../../../models/main/test/credential-broker.test.ts) reject a stale
selection revision even if the updated list still allows the same assistant.
