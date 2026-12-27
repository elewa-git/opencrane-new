# Stop reach, reasons and recovery

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Budget stop tests](../README.md) › Stop reach, reasons and recovery

An incorrect stop can halt unrelated turns, revive refused work or give someone the wrong
explanation.

## Main files

- [budget-stop-handler.test.ts](budget-stop-handler.test.ts) — Check which turns and queued
  messages a saved stop closes, including after redelivery
- [budget-stop-message.test.ts](budget-stop-message.test.ts) — Check that replies and saved
  reasons name the caps that apply
- [budget-stop.test.ts](budget-stop.test.ts) — Exercise ceiling limits, scope isolation and
  stop recovery after replay

[Verification](../README.robot.md#verification)
