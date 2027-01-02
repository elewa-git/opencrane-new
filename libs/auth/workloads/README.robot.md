# Workload key contract

## Signature algorithm

Import `algorithm` from `@opencrane/auth-workloads/public-keys`. It is the
literal `ES256` used by [tokenIssuer and tokenVerifier](../tokens/src/tokens.ts).
The [token tests](../tokens/test/tokens.test.ts) sign and check computer and turn
passes. The [scanner tests](../tokens/test/scanner-tokens.test.ts) exercise
the same signer with a different audience.

The package reads no files, opens no connections and holds no private key.

## Public verification keys

The [private launcher](../../../apps/server/src/models-main.ts) reads
`MODEL_JWKS_FILE`. It passes decoded JSON to `verificationKeys` before starting
a private listener. Require a non-empty `keys` array and check every entry.
The key type is `EC`, the curve is `P-256`, and `kid`, `x` and `y` must be strings.
Missing `alg` and `use` default to `ES256` and `sig`. Extra fields on a key
are refused. Extra fields on the outer object are discarded.

[Key file tests](test/key-set.test.ts) check these fields. The schema checks
the file format. The token verifier still has to verify every signature.
