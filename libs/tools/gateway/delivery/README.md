# Gateway route delivery

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Gateway tool settings](../README.md) › Gateway route delivery

**Putting a reviewed tool list into use at the gateway**

A reviewed tool list is saved with its generation → **Approved routes are installed and the loaded version is confirmed** → The gateway can begin admitting tool calls

People need tool calls to follow the list that was reviewed. Confirming what the running
gateway loaded prevents calls from being admitted against an unconfirmed configuration.

## Where it fits

The gateway configuration worker uses this package when it handles the latest settings request.
Delivery saves the running process's receipt, which shows the revision it loaded.

### Business logic

```mermaid
flowchart TD
  decision{"May this worker change the running gateway?"} -->|Yes| accepted["Install routes and confirm the loaded revision"]
  decision -->|No| other["Rebuild state and leave files unchanged"]
```

- Confirm the exact loaded configuration before admitting tool calls.
- Limit calls to the tool names enabled in the review.

[Route rendering and delivery](src/README.md) · [Route rendering tests](test/README.md) · [Technical guide](README.robot.md)
