# Withdrawing outdated tool approvals

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Withdrawing outdated tool approvals

**Keeping tool consent tied to the request a person reviewed**

A person is asked to approve a tool call → **This package checks later changes against that request** → The caller keeps or closes the approval

Consent applies to a particular turn, member and tool. If access is revoked or the conversation
moves on, an old approval must no longer let that tool call proceed.

## Where it fits

The approvals code in Models uses these checks for pending requests, and the original call
status check also imports the invalidation entry. The result explains the first saved change
that made an approval stale, so the caller can close it with a reason.

### Business logic

```mermaid
flowchart TD
  decision{"Has a later change ended the approval?"} -->|Yes| accepted["Withdraw it with the first recorded cause"]
  decision -->|No| other["The approval still covers the request"]
```

- An approval ends when its original turn ends or a newer request replaces it.
- A revoked grant or a relevant change to the reviewed tool withdraws the approval.
- A takeover must match the same turn and Computer generation as the request.

[Approval withdrawal source](src/README.md) · [Approval withdrawal tests](test/README.md) · [Technical guide](README.robot.md)
