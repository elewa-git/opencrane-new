# Connection fixtures

Supply local accounts and credentials for private connection tests.

## What it is responsible for

Prepare OAuth consent, service credentials and local provider replies for account tests.

## Main files

- [Profile receipts](profiles/README.md) recover saved changes and check access during a read.
- [Demo provider](demo/README.md) runs the private account checks in a separate process.
- [Member sessions](personal-oauth.ts) tie the signed-in member to a local provider.
- [OAuth consent](oauth-consent.ts) starts sign-in and returns the provider’s decision.
- [Temporary secret storage](oauth-custody.ts) answers the same requests as Kubernetes Secrets.
- [OAuth provider](oauth-provider.ts) signs local tokens and can refuse refresh requests.
- [Personal keys](personal-key.ts) connect a member to the demo provider.

## How it connects

[Connection tests](../../connections/README.md) choose the account and consent outcome for
each request.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/oauth
```
