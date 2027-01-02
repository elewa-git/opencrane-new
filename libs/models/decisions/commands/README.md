# Private command contracts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Private command contracts

**Handling private spending and child conversation commands**

A service receives a private command → **Shared contracts define the caller identity and accepted fields** → The command's handler uses the checked details

Spending choices and child starts must be tied to the right person or computer. A credential
issued for another installation is rejected.

## Where it fits

The gateway command code in the models library uses the child start route. The agent gateway
and budget service use the shared command types to agree on what each handler receives.

### Business logic

```mermaid
flowchart TD
  decision{"Was the credential issued for this installation?"} -->|Yes| accepted["Continue with the command's other checks"]
  decision -->|No| other["Reject the credential"]
```

- Each private command is limited to its caller identity and the fields its route supplies.
- A signed spending choice is checked against the current member and the original writer.

[Command routes and types](src/README.md) · [Technical guide](README.robot.md)
