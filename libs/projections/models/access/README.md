# Model access projection

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Model read projections](../README.md) › Model access projection

**Listing who has been given access to models and tools**

Access is given or removed → **Access list is updated** → Administrator reviews the list

An administrator may need to know which people, teams or assistants were given a model, and
when that last changed. This list brings the saved decisions together in one place. It reports
access and does not grant it.

## Where it fits

Administration pages use the list to show recorded access. Budget choices and tool rules read
the same records, and the Models library consults them when checking a request.

### Business logic

```mermaid
flowchart TD
  decision{"Is a current name known for the recipient?"} -->|Yes| accepted["Show that name"]
  decision -->|No| other["Show the recorded identifier"]
```

- A member, a team and an assistant stay separate in the list even if they share the same
  identifier.
- A saved grant still appears after its recipient has left, so the record remains open to
  review.

[Access projection source](src/README.md) · [Tool reference query tests](test/README.md) · [Technical guide](README.robot.md)
