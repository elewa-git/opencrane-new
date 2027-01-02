# Model routing

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Model routing

**Preparing an assistant turn for a model**

Server admits a task → **The task's model is selected and its gateway request prepared** → The request follows the ordinary or personal plan path

Conversation turns and small jobs such as titles suit different models. Choosing by task keeps
success, response time and spend in balance.

## Where it fits

The computer gateway proxy and turn code use these helpers when handling model requests. They
receive the model choice, path or request details needed for the turn.

### Business logic

```mermaid
flowchart TD
  decision{"Charged to the member's ChatGPT plan?"} -->|Yes| accepted["Use the personal plan path"]
  decision -->|No| other["Use the ordinary path"]
```

- Only a named task with a configured model can be routed.
- Requests charged to a member's ChatGPT plan use a separate gateway path.

[Routing source](src/README.md) · [Routing tests](test/README.md) · [Technical guide](README.robot.md)
