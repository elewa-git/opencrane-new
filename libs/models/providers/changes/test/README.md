# Retry recovery tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model Provider Operations](../../README.md) › [Provider Lifecycle Changes](../README.md) › Retry recovery tests

An administrator may try again after losing a reply. These tests check that the original change
is found without saving it twice, and that a different request is not mistaken for it.

## Main files

- [provider-change.test.ts](provider-change.test.ts) — Safe retries after a lost reply

[Verification](../README.robot.md#verification)
