# Personal tool checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Personal tool checks

**Using a personal account with a tool during a turn**

A turn requests a personal tool → **Check the tool and selected account** → Models makes the final access check

People need a tool call to use the account they chose for that turn. Checking the choice and
consent first stops a call from moving ahead with a different account.

## Where it fits

The Models decision code calls this package when a turn requests a personal tool. It gets back
the checked tool and account context, which it uses in the final access and release checks.

### Business logic

```mermaid
flowchart TD
  decision{"Do the account revision and consent match?"} -->|Yes| accepted["Continue to the final access check"]
  decision -->|No| other["Do not accept the account choice"]
```

- Use only the account choice signed into this turn for the requested server.
- The selected revision and consent must match the tool.

[Account and tool context](src/README.md) · [Technical guide](README.robot.md)
