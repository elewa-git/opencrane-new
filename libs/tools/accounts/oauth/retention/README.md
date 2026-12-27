# Retained OAuth access tokens

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [OAuth Tool Accounts](../README.md) › Retained OAuth access tokens

**Keeping short-lived sign-in access tokens safely tracked across renewal until expiry or revocation**

Renewal prepares credential swap → **Retain access copy for its generation** → Expired copy retired or revoked

When a renewal swaps out an older refresh token, the earlier access token can still grant
provider access for a short period. Holding one generation-bound copy stops active access from
slipping past revocation and avoids removing tokens prematurely.

## Where it fits

Renewal saving calls this package to store a still-live access token before older refresh
credentials are removed, and revocation material resolution reads retained copies to find
tokens that may still work at the provider. Connection reconciliation calls expiry retirement
to delete copies whose expiry is proven in saved account history.

### Business logic

```mermaid
flowchart TD
  decision{"Does saved account history prove this generation has expired?"} -->|Yes| accepted["Delete the matching access-only copy"]
  decision -->|No| other["Keep the retained access copy in place"]
```

- A still-live access token must be stored as one access-only copy tied to its original saved
  generation before either old refresh-token copy is deleted.
- An access-only copy is removed only when saved account history for that generation proves it
  has expired.

[Access retention modules](src/README.md) · [Technical guide](README.robot.md)
