# Access rule integration tests

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Integration tests](../README.md) › Access rule integration tests

**Checking access rules before a change is accepted**

A maintainer changes access or event handling code → **These suites check saved events, permissions and receipts together** → The maintainer reviews any mismatch before continuing

Members rely on access following the recorded history. A mistake here could leave a removed
person with access or block a rightful owner.

## Where it fits

Developers and CI run these suites when checking authorisation changes. The pass or fail result
shows whether the covered rules still hold.

## Packages

- [Permission ordering tests](order/README.md)
- [Routine access tests](routines/README.md)
