# OAuth Identity Verification

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [OAuth Tool Accounts](../README.md) › OAuth Identity Verification

**Confirming signed OAuth identity evidence before saving or refreshing an account**

Worker holds private provider reply bytes → **Verify signed identity offline with operator key** → Worker saves or refreshes the confirmed account

Confirming an external sign-in requires proof that the identity belongs to the right user and
application without leaking secrets. Offline verification with the operator's public key avoids
fetching remote provider URLs and stops credential or refresh material from entering public
account fields.

## Where it fits

OAuth confirmation, consent and refresh workers rely on this package after receiving a provider
reply. They use the returned signed identity evidence to confirm the account or reject
unverified and unsafe claims.

### Business logic

```mermaid
flowchart TD
  decision{"Does the identity claim list multiple audiences?"} -->|Yes| accepted["Accept only with the configured authorised party"]
  decision -->|No| other["Match the single configured application binding"]
```

- Signed identity bytes are verified offline with the operator's configured public key, without
  following provider URLs.
- Verified identities must bind to the configured application, and multiple audiences are
  accepted only with the configured authorised party.
- Public OAuth account fields containing credential patterns or refresh material are refused
  before an account can be saved.
- Older attempts lacking a nonce or verification settings stay unconfirmed.

[Offline identity verification](src/README.md) · [Identity verification and leak prevention](test/README.md) · [Technical guide](README.robot.md)
