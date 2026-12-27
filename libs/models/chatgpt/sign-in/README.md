# ChatGPT sign-in and renewal

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Personal ChatGPT plans](../README.md) › ChatGPT sign-in and renewal

**Establishing and maintaining a member's ChatGPT connection**

A member begins sign-in or a saved grant is needed → **This library verifies the sign-in or renews the grant when due** → Account linking uses the verified identity or current grant

Connections need to last beyond the first sign-in without outliving a member's access. Checking
the time left also stops a call from starting on a token that is about to expire.

## Where it fits

The account linking library uses this code for sign-in and before personal replies. It gets
back a verified sign-in result or a grant status that shows whether the connection can be used.

### Business logic

```mermaid
flowchart TD
  decision{"Does the grant have over five minutes left?"} -->|Yes| accepted["Use the saved grant"]
  decision -->|No| other["Try to renew it"]
```

- An identity token must belong to the same client and sign-in attempt
- Membership is checked again just before a renewed grant is saved
- A temporary provider failure leaves the grant in place for a later attempt

[Sign-in source](src/README.md) · [Technical guide](README.robot.md)
