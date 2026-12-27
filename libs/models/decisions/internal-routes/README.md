# Gateway keys and provider checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Gateway keys and provider checks

**Confirming a provider request before a credential is released**

Gateway asks for keys or a final provider check → **Return public keys or check the exact operation** → Gateway uses the keys or the permission result

The final check ties a provider credential to one approved operation. If it were skipped, a
credential could be released for a provider request that nobody had approved.

## Where it fits

The decision server uses these routes to answer Gateway. Gateway receives either the public
verification keys or the result of its final provider permission check.

### Business logic

```mermaid
flowchart TD
  decision{"Is this exact provider operation permitted?"} -->|Yes| accepted["Credential can be released"]
  decision -->|No| other["Credential is withheld"]
```

- The exact provider operation must pass its check before a credential is released to Gateway.

[Internal route source](src/README.md) · [Technical guide](README.robot.md)
