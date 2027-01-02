# Model gateway integration checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Model gateway integration checks

**Admitting a model call, charging for its use and explaining the decision later**

A member's request reaches the test Gateway with a spending cap → **These checks compare admission, charging and saved history** → A developer reviews any mismatch before changing the Gateway

A lost or repeated usage record can leave a team with the wrong remaining budget. An unclear
audit trail also makes a refused call hard to explain.

## Where it fits

A developer runs this suite after changing admission, pricing or settlement. The results show
which expectation no longer holds and guide the fix.

### Business logic

- One provider usage report changes a reservation once, even after repeated delivery or a
  change of writer.
- Audit replay joins only trusted request IDs and leaves private input out.

[Admission, charging and audit replay](test/README.md) · [Technical guide](README.robot.md)
