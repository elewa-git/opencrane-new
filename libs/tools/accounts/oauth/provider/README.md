# OAuth Provider Transport and Redirects

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [OAuth Tool Accounts](../README.md) › OAuth Provider Transport and Redirects

**Sending private OAuth requests to an approved provider and validating callback addresses**

Worker loads trusted operator provider settings → **Check redirect address and send provider request** → Worker checks identity or completes account update

Contacting an external sign-in provider carries network and credential risks if addresses shift
mid-request or responses hang. Pinning checked addresses, enforcing a shared deadline and
retaining reply bytes in private custody protect workers from forged endpoints and stalled
calls.

## Where it fits

Consent, confirmation, renewal and revocation workers invoke the provider transport during
token exchanges and revocations, while OAuth attempt preparation calls the redirect checker.
Callers receive validated account-check fields alongside private reply bytes or an approved
callback URI.

### Business logic

```mermaid
flowchart TD
  decision{"Is the request a token revocation?"} -->|Yes| accepted["Send to the dedicated revocation endpoint"]
  decision -->|No| other["Send selected grant fields to the token endpoint"]
```

- The provider transport is configured exclusively from trusted operator settings and stays
  private to the calling worker.
- Address lookup, final permission checking and reading the response share one fixed deadline
  that aborts unfinished calls.
- Exact loopback HTTP is accepted solely for a local browser callback and refused for provider
  requests or ambiguous URLs.
- Token grants and revocations use separate endpoints and transmit only the fields required for
  the selected operation.

[Provider transport and redirect checks](src/README.md) · [Provider transport and redirect safeguards](test/README.md) · [Technical guide](README.robot.md)
