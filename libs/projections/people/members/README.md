# Member and inventory projections

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [People read projections](../README.md) › Member and inventory projections

**Keeping track of members and what they were responsible for**

Membership or ownership changes → **Update the member list and history links** → Reviewer looks up the person's history

When someone leaves, an administrator needs to know which conversations, computers, agents and
access grants were linked to them. This library copies those facts from the event log into
tables that are easy to search. Earlier owners stay findable even after responsibility has
passed to someone else.

## Where it fits

Operations workers keep the member list up to date, and the rebuild command can recreate it.
Departure reviews use the history links to find what a person was responsible for, and access
checks use them to find the relevant records.

### Business logic

```mermaid
flowchart TD
  decision{"Is the required link complete and valid?"} -->|Yes| accepted["Save the history link"]
  decision -->|No| other["Reject the link"]
```

- An invitation does not give someone any authority.
- Removed members stay in the table so their details can still be shown.

[Member and inventory modules](src/README.md) · [Inventory replay tests](test/README.md) · [Technical guide](README.robot.md)
