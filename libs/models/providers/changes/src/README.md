# Lifecycle change handlers

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model Provider Operations](../../README.md) › [Provider Lifecycle Changes](../README.md) › Lifecycle change handlers

Start with model choices, the simplest change. Then read how lost replies, retirement reviews
and managed calls are handled.

## Main files

- [models](models/README.md) — Describes model choices and the facts used to review a change
- [provider-bindings.ts](provider-bindings.ts) — Save a model choice for a task and pick the
  first chat default
- [binding-command.schema.ts](binding-command.schema.ts) — Check a requested choice
- [binding-request.logic.ts](binding-request.logic.ts) — Compare a requested choice with the saved
  one
- [provider-dependencies.procedure-step.ts](provider-dependencies.procedure-step.ts) — List the choices that depend on one
  provider
- [provider-change.ts](provider-change.ts) — Find a saved change after a lost reply
- [provider-retirement-preview.ts](provider-retirement-preview.ts) — Show what retiring a
  connection would affect
- [retirement-sources.procedure-step.ts](retirement-sources.procedure-step.ts) — Read the providers, assistants and routines
  for that review
- [retirement-dependants.logic.ts](retirement-dependants.logic.ts) — Work out which assistants would be
  affected
- [retirement-budget.infra.ts](retirement-budget.infra.ts) — Read the payer and limits that a replacement
  would use
- [provider-switch-on.ts](provider-switch-on.ts) — Turn on managed calls once every check passes
- [switch-on-configuration.logic.ts](switch-on-configuration.logic.ts) — Check that providers and choices
  are ready
- [switch-on-legacy-turns.logic.ts](switch-on-legacy-turns.logic.ts) — Find turns that still use the earlier
  shared key
- [switch-on-spending.logic.ts](switch-on-spending.logic.ts) — Find money that is held or may still be
  charged

[Verification](../README.robot.md#verification)
