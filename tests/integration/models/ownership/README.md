# Ownership and membership checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Ownership and membership checks

**Keeping owners, members and their assistants' access correct as people join, leave or change role**

People join, leave or change role → **These tests replay and overlap those changes** → A developer checks who ends up with ownership and access

Two changes arriving together can leave the wrong person in charge. Replaying old records could
also return models or personal Memory to someone who has left.

## Where it fits

No production caller is recorded. Changes to ownership, membership or grant backfill are the
reason to run this suite, and its results show a developer which history produced the wrong
owner or access.

### Business logic

- An old grant never overrides a later removal or revocation
- Ownership is confirmed only if it has not changed since it was checked

[Ownership through change](test/README.md) · [Technical guide](README.robot.md)
