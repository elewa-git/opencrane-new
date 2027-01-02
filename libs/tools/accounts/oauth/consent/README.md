# Personal OAuth consent

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [OAuth Tool Accounts](../README.md) › Personal OAuth consent

**Connecting a member's personal tool account**

Server receives personal OAuth request → **Manage consent, exchange and confirmation** → Server returns link, receipt or status

When a member signs in with an external provider to connect a personal account, this package
guides the approval flow from consent link through confirmed connection. Strict checks on the
callback, requester, permissions and claim position stop duplicate activations or mismatched
sign-ins from attaching the wrong account to a profile.

## Where it fits

Personal OAuth routes on the server call the public actions to start provider sign-in, finish a
callback, check connection status or cancel an attempt. Those routes receive the provider
consent URL and scopes, a confirmation receipt with no credentials, connected status for the
selected profile or a verified cancellation result to return to the member.

### Business logic

```mermaid
flowchart TD
  decision{"Is a matching activation already recorded?"} -->|Yes| accepted["Recover the existing activation and receipt"]
  decision -->|No| other["Exchange code once and confirm account"]
```

- Starting sign-in verifies the registered callback before returning the provider consent URL
  and scopes.
- A live claim allows one code exchange and rejects claims belonging to another attempt,
  account or requester.
- Permissions are rechecked after resolving the provider address and again alongside expiry
  before conditional confirmation under the profile lock.
- A connected account is reported only for the selected profile with a current grant, and
  cancellations must match the original request.

[Confirmation, exchange worker and actions](src/README.md) · [Technical guide](README.robot.md)
