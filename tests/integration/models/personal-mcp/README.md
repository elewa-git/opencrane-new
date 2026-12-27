# Concurrent personal tool checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Concurrent personal tool checks

**Letting several people use the same tool server through their own accounts**

Two members' assistants request calls to one server → **These checks overlap their permissions, receipts and personal key releases** → A developer traces any crossover to the affected request

Two colleagues may use the same tool at the same moment. A mix-up could send one person's
request with the other's account.

## Where it fits

A developer runs these checks when changing personal dispatch or key release. The results show
whether each request kept its own identity, receipt and current permission.

### Business logic

- A personal lease belongs to one person's request and is burned if used with another's.
- Live permission must still be available after personal key material is read.

[Separation between simultaneous callers](test/README.md) · [Technical guide](README.robot.md)
