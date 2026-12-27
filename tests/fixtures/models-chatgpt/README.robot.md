# ChatGPT Link and Renewal Fixtures

[ChatGPT Link and Renewal Fixtures](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-chatgpt-fixture/grant` | [test/chatgpt-grant.ts](test/chatgpt-grant.ts) |
| `@opencrane/models-chatgpt-fixture/issuer` | [test/chatgpt-issuer.ts](test/chatgpt-issuer.ts) |

## Contract

- Uses `jose` in `testIssuer` and `rotatedReply` to sign offline account ID tokens and rotate
  both tokens by default.
- Provides `inspectTestConsent` to verify owner, provider and private consent identifiers in
  legacy encrypted test files while withholding token values.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/models-chatgpt
```
