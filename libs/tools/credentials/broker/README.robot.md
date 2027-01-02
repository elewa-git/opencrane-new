# Personal credential delivery

[Personal credential delivery](README.md)

## Public import

`@opencrane/tools-credentials-broker` exports `personalDispatch` only. The broker and its types
have no subpath. The [dependency rules](../../../../.dependency-cruiser.cjs) allow
[MCP sending](../../mcp/sender/README.robot.md) and the tests to import it.

## Private single-request credential broker (Part of #49)

[credential-broker.ts](src/credential-broker.ts) has no public export or route. It takes authenticated request
context and reads the exact saved allowed decision. Concurrent requests on one server
keep separate personal selections, custody reads and release audits, including when
their dispatch admissions overlap. [Authz](../../../authz/tools/src/mcp-position.ts)
checks the saved positions before the release and again before the send.
Ownership, selected profile,
verified account, generation and scopes come from saved records. The existing
selection check validates current configuration and tool scopes. The personal broker
still refuses company releases. The separate company audit check verifies its frozen
routine run, explicit company choice, synthetic verified account identity, current
published free Allow rule and exact tool revision. Its trusted caller supplies current computer, turn,
requester/assistant permissions, approval and budget checks through `prepareAccess`.
No production caller supplies this contract yet.

The broker holds the shared profile lock through release confirmation, exact
UID/version custody reads and the private callback. Validation, history and lock
failures wait behind one permission decision. An established MemberAccessRefused
keeps its identity through later audit, expiry and unlock failures. Release audit
confirmation precedes every custody read, so an audit outage reads no material.
A custody failure can leave a saved audit, which grants no retry or resend. A lost lock session refuses the send.
Only the access token reaches that callback. A RAM reference expires within 30 seconds; final authority keeps its original
deadline, capped at two seconds. References are dropped before awaiting the callback.
JavaScript does not guarantee secure erasure, and the callback must not retain material.
The callback is invoked once; failures never grant another invocation. A fresh audit
append is required. Duplicate or unknown append outcomes cannot send. `recover` reads
the original receipt only; restart never rebuilds a lease from that receipt.

Release records prove authorisation, not upstream success. The personal broker added no
public API field; the separate company audit has its own strict release variant. Request
context uses existing audited names and digests. Security rules and
both authority test files remain unchanged. Tests use real NATS/PostgreSQL and the real
custody adapter against a synthetic HTTP transport. A recording HTTPS fixture now also
checks the governed personal path. Replay checks invoke the operator's Node entrypoint
directly and retain their ten-second deadline. The hostname case holds the dispatch
clock so that it reaches certificate verification; separate expiry cases check the limit.
The models process needs
`CONNECTION_CUSTODY_FILE`. OAuth also needs `MCP_OAUTH_CONFIGURATION_FILE`, a JSON
object keyed by server id, reread on each use. Bearer selection instead checks the
saved identity-tool revision and account evidence against the current reviewed policy.
Identity verification and dispatch check encoded text for credentials in the same helper. Identity
subjects containing the key or a continuous part of at least eight characters are
refused before staging or append, including nested URL encoding and base64.
The selected profile, current generation, scope, review and access bind the signed
turn, approval and permit. A
confirmed release
append comes before the allowlisted outbound header. Caller cookies, alternate keys and
profile headers do not reach the tool server. A missing audit or changed access sends
nothing. Dispatch checks later turn and computer activity before reading the credential.
It rechecks loaded memory references and current memory grants during the renewed
two-second access check. A fact forgotten after permit issue refuses release.
The gateway's reply scan is best effort. It checks decoded JSON keys and values,
their joined text, text blocks, serialised JSON and the remote content type. It checks
the full released access token and long continuous parts, including in base64 and
URL-encoded text. A match returns a fixed JSON-RPC error with no upstream data. Other
valid upstream JSON-RPC errors also return that fixed error. The gateway sets its own
content type.

The scan cannot recognise every copied credential. A remote server can arrange
fragments so the scan does not see them together as one long piece. Those fragmented
echoes are an accepted residual risk. The trust boundary is the reviewed,
admin-approved tool server: only that server receives a personal credential, and
only for a call with a current Allow rule or approved Ask.
After each wait, [the request check](../../mcp/dispatch/src/mcp-dispatch-request.ts) refuses a
disconnected caller or an expired permit. The original access deadline still applies.

For an installed route, pass the original bytes, checked destination and optional
signed Memory context to [local delivery](../../local/README.robot.md).
Keep the permit map and permission checks with the dispatcher.

For a remote call, [Tools](../../remote/README.robot.md) selects the
fields the network client needs. [Personal delivery](src/personal-mcp-dispatch.ts)
prepares the broker before budget admission and supplies the outcome recorder
before the broker releases the key. Pass the credential only to the sender.

For published tools, [dispatch](../../mcp/sender/src/mcp-dispatch.ts) requires both `status` and
`outcome.kind` to be `appended` for the start. The store also returns an
`appended` status when it finds a previously saved command. In that case
the outcome is `duplicate_saved`. A duplicate or a missing outcome allows
neither a send nor a refusal record against the earlier call.

An uncertain HTTPS result stays unknown and cannot be resent. Company dispatch and
fresh-install provider qualification remain NOT RUN.

The company path uses `routine-company-release.ts` to check a frozen run, current
choice, verified account and free published tool before `confirmCredentialRelease`.
The requested tool needs a configured scope mapping. Every required scope must be
present in both the verified account and the run's saved scope limit. Another usable
tool cannot make the requested tool eligible.
The audit helper then claims one audit. The personal broker still refuses company
decisions. The profile reader is injected; no production company verification
reader or caller is registered.
No company material is read. Company activation and routine execution remain unavailable.
Tests use disposable NATS, PostgreSQL and OpenFGA with synthetic verification.

The company audit now requires one exact owner Ask before claiming a release.
The request, human approval and models use must be the only three saved Ask
events. The request expires within 15 minutes. Its strict routine binding must
match the release and frozen active run. The caller's current access check and
the exact Ask stream position are checked again before the audit append. The
current registered destination, tool revision, catalogue schema and account
profile must still match. An unchanged catalogue check keeps the saved policy
revision valid even though the server stream position advances. A failed read,
extra use or changed field refuses.
No production company sender or custody hand-off is enabled by this check.
