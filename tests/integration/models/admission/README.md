# Model admission checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Model admission checks

**Approving a model request and reserving its budget before anything is sent**

A conversation turn asks to use a model → **These tests disturb the decision with delays and competing changes** → A developer inspects the outcome and any money still reserved

A person may stop a turn or lose access seconds before a model request leaves. Poor timing here
could send unwanted work or tie up budget for a request that never went out.

## Where it fits

No production caller is recorded. A developer runs this suite after changing admission, grants
or reservations, then uses the results to trace a wrong decision or leftover hold.

### Business logic

- A revocation before sending releases the model reservation at zero
- Activity in another conversation does not block this decision

[Admission under pressure](test/README.md) · [Technical guide](README.robot.md)
