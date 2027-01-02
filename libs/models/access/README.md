# Model access

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Model access

**Giving people and assistants access to models**

A member joins, an assistant is created or onboarding finishes → **Matching model grants are recorded as events** → Access lists catch up with the recorded changes

New members and assistants need the right models without someone granting each one by hand.
Existing grants and revocations win, so an automatic grant does not undo an earlier decision.

## Where it fits

The Ops worker uses the grant handler when membership, assistant and onboarding events arrive.
The admin permissions code reads back saved grant details and whether the access tables have
caught up.

### Business logic

```mermaid
flowchart TD
  decision{"Existing grant or revocation?"} -->|Yes| accepted["Keep the earlier decision"]
  decision -->|No| other["Record the new grant"]
```

- Members who have since left receive no grants from the event.
- Personal Memory access waits until the member has finished the welcome and their assistant
  exists.

[Access source](src/README.md) · [Technical guide](README.robot.md)
