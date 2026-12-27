# Signed service commands

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model gateway](../README.md) › Signed service commands

**Handling budget, account, provider and child work requests between services**

A service sends a signed command → **The command handler checks the caller and the signed fields** → The operation's owner completes its checks and a response is returned

Services need a controlled way to request changes such as a new budget. Checking the original
signed fields stops an altered amount from reaching the budget writer.

## Where it fits

The Agent Gateway command listener and the Budget app use this package to handle signed
commands. The sender receives a response once the operation's owner has finished checking the
request.

### Business logic

```mermaid
flowchart TD
  decision{"Are the caller and signed fields valid?"} -->|Yes| accepted["Pass to the operation's owner"]
  decision -->|No| other["Refuse the command"]
```

- Each caller can reach only the operations offered to signed services
- The budget writer makes the final decision on whether to record a change

[Command handlers](src/README.md) · [Technical guide](README.robot.md)
