# Tool credential maintenance

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool accounts](../README.md) › Tool credential maintenance

**Removing private credential copies that are no longer needed**

An account change or scheduled scan finds a private copy → **Check the copy against its saved account history** → Remove a permitted copy or keep it for a later check

Replaced credentials should not linger, but removing the wrong copy could break a member's
working tool. Checking the saved history protects active accounts during cleanup.

## Where it fits

The operations worker uses the cleanup handler for saved account changes and runs the scheduled
scan. Completed scan pages produce counts that can be logged without exposing account details.

### Business logic

```mermaid
flowchart TD
  decision{"Can ownership and history be proved?"} -->|Yes| accepted["Apply the saved account's cleanup rules"]
  decision -->|No| other["Keep the copy for a later attempt"]
```

- Remove a private copy only when its account history permits it.
- Check only copies that belong to this silo.

[Cleanup and scheduled checks](src/README.md) · [Technical guide](README.robot.md)
