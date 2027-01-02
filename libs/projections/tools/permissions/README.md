# Personal tool choices

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Tool projections](../README.md) › Personal tool choices

**Managing personal tool settings**

A member's saved choice is recorded in the permission log → **This package keeps the current choice for each tool in a read table** → The member sees their choices in settings

Members need to see the mode they last saved for each tool. Showing an older choice could lead
them to change a setting that is already correct.

## Where it fits

The projector startup registers the replay handlers, and the server's tool permission
integration uses the package on the access side. A read returns one member's saved choices for
a selected tool server, ready for display in settings.

### Business logic

- Each member has one current choice per tool in each silo
- A newly saved mode replaces the displayed choice

[Tool choice source](src/README.md) · [Technical guide](README.robot.md)
