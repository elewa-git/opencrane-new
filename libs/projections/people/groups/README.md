# People group projection

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [People read projections](../README.md) › People group projection

**Showing who is in each team and what the team may use**

Team change is recorded → **Team details are updated** → Current team is shown

Someone opening a team page needs to see its current members, its assistants and what has been
shared with it. This record gathers those details from past changes. It shows recorded access
and does not grant it.

## Where it fits

Team pages ask for the current members, how each person came to belong, and the resources given
to the team. The answer fills the team list that people see.

### Business logic

```mermaid
flowchart TD
  decision{"Does the change name the right team?"} -->|Yes| accepted["Update the team details"]
  decision -->|No| other["Refuse the change"]
```

- A change that names the wrong team is refused before any team or membership record is
  altered.
- Clearing these lists leaves the event log untouched, so the lists can be built again.

[Group projection source](src/README.md) · [Technical guide](README.robot.md)
