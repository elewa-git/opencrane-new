# Turn token and allowance checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Turn token and allowance checks

**Deciding whether a private model or tool request belongs to a paid turn**

A private request arrives with a signed turn token → **Check the token and find its saved allocation** → Requester, payer and access checks continue

Each request must stay tied to the turn and allowance it was issued for. If this check were
skipped, a request from one turn could be charged to another turn's budget.

## Where it fits

The main model decision code uses the parsed claims and the matched allocation when deciding on
a request. The requester and payer checks also use the parsed claims.

### Business logic

```mermaid
flowchart TD
  decision{"Does the token name a managed provider?"} -->|Yes| accepted["Require complete provider details and keep it off the older route"]
  decision -->|No| other["Check it as an older turn token"]
```

- The paid turn must match its recorded allowance before access is granted.
- Rechecking a turn never extends its original access deadline.

[Token and allocation checks](src/README.md) · [Tool permission routes](test/README.md) · [Technical guide](README.robot.md)
