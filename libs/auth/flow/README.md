# Login flow state

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Auth](../README.md) › Login flow state

**Signing in through the organisation's identity provider**

A person starts to sign in → **Login details are sealed in a short-lived cookie** → The returning login is checked against them

Signing in sends a person away to the identity provider and back again. Without a trusted
record of where they started, the server could not tell a fresh login from a replayed one.

## Where it fits

The server's authentication routes use this package during login. They get back an encrypted
cookie value or the validated flow details, which supply the values to compare, the PKCE
verifier and the local return path.

### Business logic

```mermaid
flowchart TD
  decision{"Is the login record valid and in time?"} -->|Yes| accepted["Sign-in checks can continue"]
  decision -->|No| other["The login record is refused"]
```

- A login must finish within the allowed time or start again
- Login details that are missing, altered or expired are refused

[Login flow source](src/README.md) · [Login flow tests](test/README.md) · [Technical guide](README.robot.md)
