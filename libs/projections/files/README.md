# File Delivery Projection

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › File Delivery Projection

**Keeping the list of uploaded files and their delivery results**

Read upload and delivery records → **Update the file list** → Show files in order

Members need to see which files were uploaded and whether they were delivered. This list is
copied from the event log, so it can be rebuilt with the same results. Internal storage keys
stay out of the list.

## Where it fits

The file delivery feature asks for this list and uses it to show files in order. Administrators
also rely on it when they check that files are still listed after an upgrade.

### Business logic

```mermaid
flowchart TD
  decision{"Was the file recorded before the join position?"} -->|Yes| accepted["Leave it out of the list"]
  decision -->|No| other["Show it in the list"]
```

- Files recorded before the join position are left out of the list.
- The list never includes internal storage keys.

[File projection source](src/README.md) · [Projection replay tests](test/README.md) · [Technical guide](README.robot.md)
