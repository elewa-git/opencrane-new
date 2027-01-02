# OAuth Sign-In Attempts and Callbacks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [OAuth Tool Accounts](../README.md) › OAuth Sign-In Attempts and Callbacks

**Starting a personal or company OAuth sign-in and claiming the returning callback**

Trusted server code supplies session and settings → **Prepare attempt, publish start and claim callback** → Consent and renewal workers confirm the account

Before a user signs in at an external provider, OpenCrane binds the request to a verified
member, reviewed tools and private random checks. Handling start and callback claims under a
profile lock prevents tampered replies, stale retries or exposed authorisation codes from
attaching to an account.

## Where it fits

Personal OAuth actions, consent workers, confirmation flows, renewal workers, personal
connection setup and company OAuth invoke this package from trusted server code. They receive
sign-in receipts, consent URLs, single-use callback claims and private failure objects to drive
browser sign-in and follow-up token exchange.

### Business logic

```mermaid
flowchart TD
  decision{"Does a matching sign-in attempt already exist?"} -->|Yes| accepted["Return the original sign-in receipt"]
  decision -->|No| other["Record a new attempt under the profile lock"]
```

- Private verifiers and returning authorisation codes remain in custody storage so only their
  references enter the event log.
- Consent requests ask only for protocol permissions and those required by enabled, reviewed
  tools on the registered server and callback.
- Starting an attempt and claiming a callback run under the profile lock after verifying member
  ownership, authority and unchanged sign-in settings.
- A claimed callback is consumed once in memory and cannot be replayed from event readback
  alone to trigger a provider request.

[Sign-in start and callback handling](src/README.md) · [Private sign-in failure handling](test/README.md) · [Technical guide](README.robot.md)
