# Provider selection contracts

For people, read [README.md](README.md) first.
See the [Models contracts](../../../README.robot.md) for related topics and [test setup](../../../README.robot.md#run-and-test).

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
