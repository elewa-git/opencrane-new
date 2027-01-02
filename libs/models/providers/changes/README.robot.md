# Provider Lifecycle Changes

[Provider Lifecycle Changes](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-providers-changes/bindings` | [src/provider-bindings.ts](src/provider-bindings.ts) |
| `@opencrane/models-providers-changes/change` | [src/provider-change.ts](src/provider-change.ts) |
| `@opencrane/models-providers-changes/retirement` | [src/provider-retirement-preview.ts](src/provider-retirement-preview.ts) |
| `@opencrane/models-providers-changes/switch-on` | [src/provider-switch-on.ts](src/provider-switch-on.ts) |
| `@opencrane/models-providers-changes/provider-dependencies` | [src/provider-dependencies.procedure-step.ts](src/provider-dependencies.procedure-step.ts) |

## Contract

- Command handlers such as `providerBindingCommand`, `providerRetirementPreview` and
  `providerSwitchOn` rebuild authoritative state from saved event history alongside read
  projections.
- Recovery prefers a saved switch to managed calls when another change reused the same command
  ID and reports permission and content reader progress separately.
- Replacement checks in `providerRetirementPreview` are bounded by count and elapsed time and
  detect changes to the reviewed payer or spending limits.

See the [Models contracts](../../README.robot.md) for related topics and [test setup](../../README.robot.md#run-and-test).

## Reading a saved provider change

Check the original issuer, command, silo, event type and subject before returning
an append receipt. Compare the checked fields independently of their order in
the stored object. A missing reservation on a free check can appear as an
omitted field. Keep the order of selected models and reject different values.

Use the [file reference](../../../secrets/files/src/reference.ts) when
validating a key command. The digest still covers the silo, provider and command
in that order. Server creates the reference after checking the member.

[The provider reader](src/provider-change.ts) looks up the provider history and
a saved switch to managed calls using the same deadline. Prefer that switch
if a later edit reused the command id. Check management permission before
returning a switch receipt. [Server](../../../../apps/server/src/providers/routes.ts)
checks administrator access again before replying.

Compare the read table position with the receipt position. Report permission
updates separately using the provider creation event. For a previous check,
find the key saved at or before that position and compare it to the current
key change id. A later key cannot inherit that earlier result.

## Provider retirement preview

`provider.retired` now stops new managed decisions at initial provider history
and at the final provider-stream check. The latter reads saved events directly,
so a lagging provider projection cannot admit a call. An already admitted call
keeps its original reservation and settlement. Routing summaries apply reviewed
pauses and replacements for future turns. Provider configuration and new checks
refuse retired connections; late check results still record their actual outcome.
The retirement POST remains closed. The preview still checks late routine and
payer changes and appends nothing.

`providerRetirementPreview` reuses provider event inventory, checked assistant
history and indexed routine presence. It appends nothing. Old routine records
have no model binding, so they keep the review incomplete. Replacements need
current connection readiness, price, a configured personal payer, positive
daily and monthly limits, and the personal owner's and assistant's saved and
live model grants. Shared audiences are unproved and offer pause only. Each
preview checks at most 200 candidate or owner steps within ten seconds. It
marks assistant dependencies unavailable if that work is incomplete. Pages
carry provider and routine positions. Routine absence is checked again after
candidate work. Current admin access is checked again before the reply. The
retirement command remains later work.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/providers/changes
nice -n 10 npx vitest run libs/models/providers/changes/test
```
