# Workload key contract

## Signature algorithm

Import `algorithm` from `@opencrane/auth-workloads/public-keys`. It is the
literal `ES256` used by [tokenIssuer and tokenVerifier](../main/src/tokens.ts).
The [token tests](../main/test/tokens.test.ts) sign and check computer and turn
passes. The [scanner tests](../main/test/scanner-tokens.test.ts) exercise
the same signer with a different audience.

The package reads no files, opens no connections and holds no private key.
