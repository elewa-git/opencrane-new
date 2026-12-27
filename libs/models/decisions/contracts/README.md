# Decision service interfaces

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Decision service interfaces

**Agreeing how permission checks connect to Agent Gateway**

An app prepares the services a decision needs → **Shared types define the options, permit operations and listener handles** → The app connects the decision handler and opens its own listener

Several apps and libraries rely on the same agreement. A changed interface can require matching
updates in each of them.

## Where it fits

Approver and Agent Gateway use these types when assembling their listeners. They get
compile-time descriptions of the options and handles to pass between components.

### Business logic

- Permission checks receive only the operations needed to manage a permit
- Operator settings cannot grant authority to send individual requests

[Interface definitions](src/README.md) · [Technical guide](README.robot.md)
