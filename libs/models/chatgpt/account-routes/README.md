# Personal ChatGPT account requests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Personal ChatGPT plans](../README.md) › Personal ChatGPT account requests

**Linking and using a personal ChatGPT plan**

A member sends a signed request → **The member and request are checked** → The account is linked or the plan is confirmed

A member may lose access while sign-in is still under way. Without a second check, their
account could be linked after access was removed.

## Where it fits

The [gateway service commands](../../gateway/service-commands/README.md) package passes personal
account requests to `personalPlanRoute`. The route handles the link, status or plan request for the
signed member.

### Business logic

```mermaid
flowchart TD
  decision{"Is the signed member still active?"} -->|Yes| accepted["Continue the account request"]
  decision -->|No| other["Refuse the account request"]
```

- Only the signed, active member of this installation can manage their personal account link.
- Linking an account does not authorise a reply.

[Account request handling](src/README.md) · [Technical guide](README.robot.md)
