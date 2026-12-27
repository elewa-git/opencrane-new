# Test budget identities

[OpenCrane](../../../../../README.md) › [Shared tests](../../../../README.md) › [Shared test fixtures](../../../README.md) › [Test credentials and network ports](../../README.md) › [Credential and port helpers](../README.md) › Test budget identities

Permission tests need separate users with their own certificates and private NATS keys. This
shows that a refusal comes from the user's rights and not from a shared login.

The test broker helper and the identity security test use this file to add a budget writer for
one silo and a separate administrator who creates or restores the log. The ordinary command
user can still read the log for backup and replay, but cannot publish budget events, restore
the log or receive private replies.

[budget.ts](budget.ts) — Temporary budget writer and restore identities

[Verification](../../README.robot.md#verification)
