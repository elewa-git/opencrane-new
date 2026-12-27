# Identity reply contracts

Import `@opencrane/protocol-identity-sessions` from a Web store.
The [claim store](../../../../apps/web/state/identity/claim.store.ts)
checks the sign-in before allowing a `POST /api/silo/claim`.

## Sessions and first ownership

[Session checks](src/identity.ts) read two parts of the same `GET /auth/me` reply.
`sessionStatusSchema` needs only a boolean `authenticated`. It ignores
`user`, even if the name is malformed. `sessionIdentitySchema` also requires
`user`, either `null` or an object with an optional string `name`.
Both drop unknown fields. A missing sign-in flag differs from a valid
`false`. Each caller handles the HTTP result and decides how to display a name.

`siloClaimReplySchema` takes its accepted results from `SiloClaimStatus`.
`SiloClaimReason` lists the reasons the browser can explain. Other string
reasons still parse so a newer server can refuse a claim safely. Omit the
reason when none is available. Only HTTP 201 with `claimed` confirms first
ownership. The [identity tests](test/identity.test.ts) cover missing fields,
malformed sessions and unknown results. [Survey name examples](test/name-suggestion.test.ts)
check that a signed-in account with no name still provides a readable session.
