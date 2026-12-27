# Lifecycle change handlers

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model Provider Operations](../../README.md) › [Provider Lifecycle Changes](../README.md) › Lifecycle change handlers

Start with model choices, the simplest change. Then read how lost replies, retirement reviews
and managed calls are handled.

## Main files

- [models](models/README.md) — Describes model choices and the facts used to review a change
- [provider-bindings.ts](provider-bindings.ts) — Save a model choice for a task and pick the
  first chat default
- [binding-request.ts](binding-request.ts) — Read a requested choice and compare it with the
  saved one
- [provider-dependencies.ts](provider-dependencies.ts) — List the choices that depend on one
  provider
- [provider-change.ts](provider-change.ts) — Find a saved change after a lost reply
- [provider-retirement-preview.ts](provider-retirement-preview.ts) — Show what retiring a
  connection would affect
- [retirement-sources.ts](retirement-sources.ts) — Read the providers, assistants and routines
  for that review
- [retirement-dependants.ts](retirement-dependants.ts) — Work out which assistants would be
  affected
- [retirement-budget.ts](retirement-budget.ts) — Read the payer and limits that a replacement
  would use
- [provider-switch-on.ts](provider-switch-on.ts) — Turn on managed calls once every check passes
- [switch-on-configuration.ts](switch-on-configuration.ts) — Check that providers and choices
  are ready
- [switch-on-legacy-turns.ts](switch-on-legacy-turns.ts) — Find turns that still use the earlier
  shared key
- [switch-on-spending.ts](switch-on-spending.ts) — Find money that is held or may still be
  charged

[Verification](../README.robot.md#verification)
