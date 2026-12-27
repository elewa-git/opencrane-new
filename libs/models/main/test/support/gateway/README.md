# Gateway usage checks

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Models and spending](../../../../README.md) › [Models](../../../README.md) › [Model and tool access tests](../../README.md) › [Model test helpers](../README.md) › Gateway usage checks

**Charging for model calls**

Send a model call → **Check its usage report** → Rebuild the audit log

A usage report may be replayed, or an alert may fail while a call is being settled. These
checks follow a call to its charge or refusal, including when the provider may already have
received it. A failure could mean a double charge, an untrusted request linked to a real
call, or private input exposed.

## What it is responsible for

Check that replay cannot charge a call twice, join an untrusted request ID
to a real call or disclose private input. Every case closes its own fixture.

## Main files

- [Settlement](settlement.ts) checks a failed alert, a changed writer
  and a provider that may have received a call.
- [Audit](audit.ts) checks accepted calls, authenticated refusals and
  rejected tokens in the usage file and the rebuilt audit log.
- [Reports](reports.ts) interrupts a selected event write or waits for an admission.
  The [fixture type](fixture.types.ts) keeps those checks on the same installation.

## How it connects

The main gateway tests run these cases in one shared test process, and each case closes the
setup it created.

The [Models fixture](../../fixture.ts) starts a local Gateway and an isolated
event log. [Budget](../../../../../budgets/settlement/README.md) checks each
provider report. The [audit projection](../../../../../projections/main/README.md)
reads the recorded decisions and outcomes.

<details>
<summary>Technical details</summary>

Follow one call from its report to a charge or a refusal. These helpers run
inside the [Gateway tests](../../gateway.test.ts), which keep the shared
test process alive and set the timeout for each case.

</details>

## How to run or test it

Follow the [local test setup](../../README.robot.md#test-dependencies).
From the repository root run
`nice -n 10 npx vitest run --maxWorkers=1 libs/models/main/test/gateway.test.ts`.
