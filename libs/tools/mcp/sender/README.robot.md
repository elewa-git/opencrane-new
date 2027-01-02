# MCP sending

[MCP sending](README.md)

## Public import

`@opencrane/tools-mcp-sender` exports `mcpDispatch` and `toolDispatchServices`.
`mcpDispatch` returns the listener and the permit operations in
[tools/mcp/dispatch](../dispatch/README.robot.md). Pass only those operations to Approver.
The [dependency rules](../../../../.dependency-cruiser.cjs) and
[service checks](../../../../scripts/ci/service-access.mjs) list who may create a sender.
The dependency rules also block direct and indirect imports of the local and remote
senders from other applications. They can still read shared request types.

## Published remote HTTPS calls (Part of #45)

[Isolation](../../../isolation/network/https/src/remote-https.ts) checks DNS and sends the
HTTPS request to a checked address. Discovery and account sign-in share that client.
Only discovery maps HTTP 401 and 403 to `discovery_sign_in` and `discovery_denied`
respectively. Other calls keep their existing refusal reasons.
Explicit operator and memory routes retain their existing contract. With no operator
route, a published remote server in account mode `none` uses only its saved locator.
Its reviewed `discoverResult` must declare
`capabilities.experimental["io.opencrane/expectedRevision"]`; otherwise it refuses
before DNS. This declaration promises atomic refusal of a mismatched
`x-opencrane-mcp-revision` before running a tool. Unsupported servers stay unavailable.
Remote calls require both dated saved evidence and the running catalogue watch at
admission and immediately before sending. A hold raised after a permit or saved start
refuses the send without opening an upstream connection. Authenticated adapter outcomes
and unknown-result handling remain unchanged. The watch reconciles a bounded list of
server ids; removal aborts active capture and retains any unresolved local drift hold.
Each capture compares the latest remote revision declaration with the saved one before
renewing dates. A withdrawn or changed declaration saves the latest discovery as a changed
catalogue, even with identical tool hashes. The hold starts before saving that event.
`mcpCatalogueWatch` accepts an optional `timeoutMs`. It defaults to 30000 ms,
as before, and bounds both the abort timer and event-store read deadline. It must
be a positive integer no larger than 2147483647. Production callers omit it; the
stalled-capture dispatch tests pass 500 ms. Failed-check saving keeps its separate
two-second deadline. Approval invalidation, retry delays and expiry rules are unchanged.

Short positive TTLs are checked after one quarter of their lifetime. Longer TTLs keep the
30-second refresh margin and the inventory's 300000 ms cap. Zero TTL remains refused.

DNS takes at most one second and no longer than the remaining permit/access lifetime,
before admission or start saving. Every answer must be public. TLS uses the checked
address, saved hostname, certificate verification and no shared agent. The existing
last gateway-position read still determines send ordering. Bytes are unchanged.
Only Host, Content-Type, Accept, Content-Length, MCP version/method/name and the reviewed
schema digest leave the process. Replies must be HTTP 200 JSON, at most 1 MiB and without
an MCP session; only Content-Type is forwarded. Errors return fixed 502/504 responses.
The whole HTTPS exchange has a 30-second deadline and never retries or follows redirects.
[Dispatch evidence](../dispatch/src/mcp-dispatch-request.ts) distinguishes a confirmed response,
a refusal before sending and an uncertain result. Remote starts carry `adapter: remote_https`.
Only the consumed permit's private callback
can save `adapter_response_received`, `adapter_transport_uncertain` or
`adapter_dispatch_refused`. The last requires a confirmed start and a refusal before
opening a connection. It allows the requester to record `approval.retry_requested`
once; the next successful call cannot reuse that proof. No money is held for these
zero-cost calls. The recorder checks
the silo, decision id, start id, connection, generation, record digest and review revision
against saved history. It uses the existing outcome id and conditional append, then reads
back a lost save reply. It never repeats the remote call. No public observation route exists.
Generic gateway evidence cannot settle a marked remote start, even when it arrives first.
Operator and memory observations keep their existing behaviour.

A complete UTF-8 JSON-RPC response with the matching id and a result or error object proves
`responded`, not tool success. Duplicate keys and malformed replies remain unknown, as do
resets, redirects, timeouts and TLS failures. The callback must confirm its evidence before
returning a checked reply; an unconfirmed save returns an empty 503. Request/reply bytes,
credentials and addresses never enter this evidence. Missing observations after a crash
remain unknown; replay never sends. A lost start reply also stays unknown. Crash
reconciliation remains separate work. Fresh-install qualification: NOT RUN.

`mcp-dispatch.test.ts` uses the recording TLS server, real gateway, NATS and PostgreSQL.
It checks exact bindings, lost saves, store outages, changed history, forged external
observations, earlier/later gateway evidence and restart without another send.
Direct recorder tests seed a saved start without sending a request. They check that
identical callbacks add nothing, foreign silos are refused, a later response cannot
confirm a saved unknown outcome, and conflicting saved evidence is refused after a
lost save reply. Each checks unchanged history and no upstream request. Removing
each corresponding guard makes its test fail.

## Tool permissions immediately before sending

Ordinary MCP permits call `currentAuthority` again during dispatch, including after
`tool.dispatch_started` is saved. This queries current IAM permissions and their
applied event receipts. It reuses the conversation history loaded before admission
and the original two-second deadline; it reads only the small access streams.
The existing activity check still catches later turn stops and access changes.

`apps/server/test/tools/integrations/integration-access-gateway.test.ts` proves the published HTTPS
path. Pausing OpenFGA after a saved start previously returned 200 and sent the call.
The regression requires refusal with no new upstream connection or bytes, alongside
a successful control, separate admission evidence and fresh-call refusal. The same
matrix covers product grant and group commands while IAM application is paused.
Fresh-install qualification is NOT RUN.

## Approval retry after an unsent refusal

[The status reader](../../approvals/src/original-call-status.ts)
reads the original approval, each used permit's decision
and dispatch record, and the computer's turn state. It never appends. A matching
models decision and dispatch record must name the same silo, approval, logical
request, permit, conversation, turn and server. Only `connection_refused` and
`adapter_dispatch_refused` prove non-dispatch. A live original turn and a matching
retained-call signal expiring within five seconds are also required for `eligible`.
Missing records and mismatched observations return `unknown`. An ended turn,
computer loss, replacement ready record or expired approval returns `ended`.
The bridge signal is an optional read input; no production bridge supplies it yet.

HTTPS `mcp-dispatch.ts` saves a confirmed `tool.dispatch_started` before budget
admission. Both steps share refusal handling. Before opening the upstream connection,
a refusal can close that exact start with `tool.dispatch_recorded`, `not_dispatched`
and trusted `adapter_dispatch_refused` evidence. Decision, start, connection,
generation, record digest and review revision must still match.

The existing `approvals.ts` retry path checks requester, reviewed arguments, expiry,
turn, grants and current access. It saves an explicit replacement use; it never
reuses the consumed permit or resends automatically. Missing or uncertain starts,
missing observations, generic 403 replies and budget non-publication alone grant nothing.

Refusal evidence history, append and readback share one extra second solely for
recording proof. Sending keeps the original access deadline. Incomplete proof leaves
retry unavailable until recovered. Optional recorder deadlines preserve existing
callers; only finite deadlines enter append commands. Private diagnostics contain
fixed stage/reason labels, elapsed milliseconds and remaining access milliseconds.
They contain no exceptions, arguments or permits. No event or HTTP schema is added.

Each MCP request keeps one reader for the immutable authority rows at its original
access-check position. Initial admission and later dispatch checks use those same
rows. Every check still reads live IAM receipts and permissions, then checks later
access, turn and memory events. The reader belongs to one request; it stores no
permission result and does not survive into a retry. Failures remain failures.

A conditional approval-use conflict rereads the saved approval state within the
original deadline. The refused caller therefore sees `approval_outcome_unknown`
after another request consumes consent, rather than its stale `approval_approved`.
Neither that read nor a duplicate receipt can grant a send.

The HTTP tests synchronise both approval-use attempts after both read the restore.
Extra tests charge 300 ms to each full member-history read, while real fixture
services and timers continue running. They retain the original deadline and prove
that repeated reads cannot prevent the admitted request from sending once.

The HTTP tests cover both refusal races, missing/lost starts, incomplete evidence,
exact saved counts and zero held/settled cents for the free tool. Existing forged
proof, changed binding, lost reply, revocation and paid hold tests are retained.
The [receipt](../../../../docs/process/budget-approval-retry/receipt.md) records own checks
and unresolved failures. Fresh-install qualification remains NOT RUN.
