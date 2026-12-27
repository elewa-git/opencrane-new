# Credential custody checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Credential custody checks

**Connecting an account and keeping its credentials tied to the right person and installation**

A person connects an account or rotates a credential → **These tests check custody, recorded history and current access** → Maintainers review any broken rule before changing connection handling

People need to know which saved credential is current and who may use it. A mistaken generation
could leave an old credential in use after it was replaced.

## Where it fits

A developer runs this package when changing bearer connections, OAuth consent or custody
records. The results show which recorded rule no longer holds.

### Business logic

- A connection is recorded only when custody of its credential is known to have succeeded.

[Credential custody tests](test/README.md) · [Technical guide](README.robot.md)
