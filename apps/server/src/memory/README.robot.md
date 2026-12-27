# Memory contracts

Use [Memory access](../../../../libs/memory/main/README.robot.md) for scope
resolution, rights and the shared refusal type. Server supplies the authenticated
requester. Check conversation membership separately before showing a source.

[Protocol](../../../../libs/protocol/memory/README.md) checks the bodies
for saving, correcting and forgetting a fact. These checks establish the command
shape only. Use [Memory changes](../../../../libs/memory/changes/README.robot.md)
to save, correct or forget a fact and recover the outcome. It owns the database
locks and conditional append. Server supplies the connections and starts a
recovery scan when it is ready to accept requests.

For a save, correction, deletion or nightly setting, pass the request body reader to
[write admission](../../../../libs/memory/write-admission/README.robot.md).
The receiving package supplies the validator. For a setting, use the
[nightly settings fields](../../../../libs/memory/maintenance/README.robot.md#maintenance-settings-and-history)
after resolving the member's scope. A malformed
fact path gives the same 404 as a refusal. A permitted request with an
invalid command gives 422. Keep Fastify's 16 KiB limit before either check.

[The failure handler](http-failure.ts) maps denied membership, group or scope access
to 404 on both reads and writes. Return 409 for a stale revision, 422 for
invalid input and 503 for an unavailable dependency. A read waiting for
permissions and a busy write keep their separate retry responses.
Use the [read values](../../../../libs/protocol/memory/reads/README.robot.md) for
scope kinds and applying permissions. Use
[receipt values](../../../../libs/protocol/memory/receipts/README.robot.md)
to distinguish a busy write from a conflict or failure.

Use [nightly history](../../../../libs/memory/maintenance-history/README.robot.md)
for both maintenance GET routes. Pass the cursor and original deadline
together. A page contains at most 20 safe receipts and 16 KiB.
It reads at most 21 saved runs for a page. Detail reads one run by its saved
position and checks the keyed reference before returning it. Database reads
share a two-second deadline. A bad query is reported only after the final
scope access check, so it cannot reveal a private scope.
Its signed cursor belongs to the requester, silo, scope, saved scope position
and read-table generation. A later scope change or rebuild rejects the old
cursor. Each receipt has a server-keyed run id; a deterministic night id never
leaves this route. The detail GET looks up one original saved receipt and gives
its saved action, intended, selected and observed times, binding member and
revision. It gives the root and accepted 100-cent allowance only for a saved
prepared receipt. An absent start time and unjoined spending are unavailable;
the allowance is never presented as a charge. Both GETs check current scope
read rights after loading, including after a failed load. They return no fact
text, input references, model output or source text. The organisation audit
link still opens the same authorised status GET.

[The models process](../models-main.ts) calls
[`prepareNightlyMaintenance`](../../../../libs/memory/maintenance/README.robot.md#nightly-preparation)
with the budget actor, provider secrets and deployment check. Memory reads
the scope history before starting the short access check.
Only the original scope and date claim can receive a result. A changed binding or
fact revision, occupied scope, expired window or unavailable managed route records
a safe refusal. A lost append reply is checked through the original night and result
id. A personal night can receive one 100-cent root through the models process's
existing budget actor. Admission reads member, assistant, payer and direct model,
memory MCP, memory-read and memory-write grants before a two-second access check.
It also checks a published, reviewed, free Allow for Correct, the current
provider key, price, computer identity and deployment
qualification. The budget actor checks all three spending ceilings in its serial
queue. The prepared scope record names the root, model and provider. Before new-admission
checks, recovery reads the original budget event in case the root was saved but the
scope result was not. It uses the saved root even after the window or binding changes.
An unresolved earlier night blocks another night's preparation. No step starts a turn,
model call, tool call or computer.

[Memory history](../../../../libs/memory/history/README.robot.md) checks
each source link and the position of the read tables.
The [search contract](../../README.robot.md#memory-scope-and-search-reads) covers exact
and prefix ranking, byte limits and signed paging for the panel and Recall.
The [server contract](../../README.robot.md) describes the existing memory commands.
The [initial personal load contract](../../../../docs/process/p4-15-pr5d/README.robot.md)
records the two evidence commands and their checks. The
[delivery contract](../../../../docs/process/p4-15-pr5f/README.robot.md) describes the
one-use internal consumer, current-reference checks and complete input limits.

Build one `RecallDelivery` from the checked page, the reply size, turn and access
checks. Include the whole JSON-RPC reply in the byte count. Return it only after
[Recall](../../../../libs/memory/recall/README.robot.md#recording-delivery)
confirms that the saved revisions are still available to this turn.

Personal Remember calls require the one-use history preparation from the gateway.
Preparation reads both the chat history and the member's saved facts.
Grant and supporting fact reads resume after their last saved position.
Membership reads select only the member and ownership streams. Each access check
uses its original event position and still checks later membership, grant and turn changes.
The fixed `memory.preparation_step` log records catalogue, policy, grant, scope and
loaded-fact confirmation times. It contains no identities, fact text or credentials. The write reads
only later changes during its short signed access check.
Older calls without initial personal loading retain their existing contract.
Other-scope writes retain their existing refusal before history preparation.

Personal initial loading and tool writes call
[`personalMemoryReadiness`](../../../../libs/isolation/main/src/workloads/package-readiness.ts)
from `@opencrane/isolation/workloads/package-readiness` to check the existing
private Memory key directory.
Keep the original directory identity across preparation and delivery.
They accept no caller evidence. The older isolated Recall helper still imports the
deployment-owned collector reader.
The collector contract defines the fixed files, current measurements and required complete
qualifications. Each command captures saved membership first and keeps one command-local
permission decision with its original access positions. MemberAccessRefused takes precedence
over dependency failures. Each initial prepare, load or release operation retains its
original ten-second deadline. Initial Memory read checks allow five seconds within that
operation. The measured slow-store release needs 8,250 ms overall at 150 ms per position
read; a two-second read check refuses it before completion. Remember write checks and
signed execution passes allow five seconds. Other append checks and signed Memory tool
passes retain two seconds. All membership, grant, Stop, turn,
reference and key checks still run. An earlier caller deadline always takes priority.
Confirmation reads watched positions in parallel. It evaluates membership positions before
other results, retaining removal priority, every position comparison and the original
deadline. A subject added during confirmation is also checked. A successful confirmation
waits for every read. A newer `mcp-memory` position is checked with the shared catalogue
authority reader. It applies saved policy events, validates their catalogue digests and
requires current published evidence with no policy revision after the original position.
A failed catalogue check followed by renewal still refuses that older access decision.
Other changed or unavailable access positions still refuse it.

Release reads all new rows returned by the relevant access, scope and turn streams,
including changes saved after the global position read. Relevant access or turn changes
refuse delivery; valid unchanged catalogue renewals use the same policy check as loading.
Changed scope rows update the selected-reference check. Each stream
bounds its own read. Unrelated chat activity does not repeat validation.
Synchronous qualification and reference-expiry checks follow the last awaited read.
Failed validation retains the original block for a fully checked retry. The consumer
reserves each attempt before waiting and removes the block only when delivery begins.

The [private turn bridge](turns/bridge.ts) starts one [revision check](../../../../libs/memory/turn-privacy/README.robot.md#watching-loaded-revisions)
per turn. It supplies the latest saved facts and controls the polling interval.
The bridge asks [Turn privacy](../../../../libs/memory/turn-privacy/README.robot.md#withdrawing-loaded-facts)
to check the cause and record withdrawal for the original turn.
Before sending Stop, ask Turn privacy to confirm the saved event. Refresh the
live connection and match every identity field before sending the frame.
The bridge passes checked saved withdrawal to the
[private reply clearance path](../chat/README.robot.md#live-private-reply-clearance)
before accepting a computer clearance receipt. Saved preparation supplies the requester,
computer generation, turn, thread and input generation; a receipt supplies no authority.
Completed turns remain tracked until checked clearance. Closure and replacement clear
the old binding without sending a Stop to a replacement process.
Saved Stop requests also clear an already delivered reply through its checked preparation.
The check uses `readChatStopRows`, outside any access deadline, and matches the conversation
and turn. A late completion cannot hide the Stop. Repeated polls notify the original
browser once and keep tracking until the computer confirms clearance.

## Initial access

Use [Initial delivery](../../../../libs/memory/initial-delivery/README.robot.md#initial-access-and-preview)
for initial permission checks and turn previews. Server supplies the current turn
and deadline. [Initial delivery](../../../../libs/memory/initial-delivery/README.robot.md#initial-delivery)
checks the keys and releases the text once.

## Assistant changes

Use [agent evidence](../../../../libs/memory/agent-evidence/README.robot.md)
to check the loaded revisions and the original turn. Use
[tool writes](../../../../libs/memory/tool-writes/README.robot.md) for
the assistant’s save and receipt. Server supplies the
signed context and calls the command for a correction or deletion. Confirm
access after the command returns before sending its receipt.

## Preparing a Memory request

Use [Recall preparation](../../../../libs/memory/recall/README.robot.md#preparing-a-tool-request)
for the read that precedes a signed call. Keep request verification and the
current access check in the [Server handler](mcp.ts).

## Recall delivery checks

Use [Memory Recall](../../../../libs/memory/recall/README.robot.md#recording-delivery)
to load the original turn and record the revisions it received. Server returns
the page only after the final check.

`listFacts` returns the page and its original scope position and generation.
The panel returns only the page. During Recall preparation,
[the reference reader](../../../../libs/memory/recall/src/recall-references.ts)
starts with the whole facts that fit on that page. It reads metadata for up to 64
identifiers at once, then up to 256 links per query in primary key order, including
links from older revisions. The reads use the original ten-second deadline.
No supporting text or ciphertext is selected. A missing count, mismatched count,
wrong owner, missing fact, later scope position or changed generation refuses delivery.
The signed pass checks the loaded graph with live keys and a single timestamp per
confirmation. It reads no scope events for this page.

The joined [backend fixture](../../test/memory/recall/recall-backend-delivery.test.ts) uses the same
MCP handlers and signed gateway contexts as production. Its response observer reads the
saved conversation evidence before the first result bytes leave the backend. Holding,
refusing or losing the append response cannot return fact text; an unknown append can
still leave loaded references in replay. Repeating that call never returns the old result.

Four content replies retain their measured byte totals under 64 KiB, with whole pages
under 16 KiB. The next call and a thirty-third distinct loaded reference return no facts.
The existing memory-context record tests separately exercise the exact cumulative byte
boundary. Discovery uses the local reviewed catalogue and makes no backend call.

Recall delivery reads the projection before its final `rights.confirm()`. That confirmation
uses the existing authority check with the original access positions and deadline.
No database read follows it. Full chat history remains outside the short check;
confirmation reads only later activity and the small access streams. Stop, removal,
closure and replacement saved during the final projection query refuse text and proof,
even when local withdrawal has not run yet.
After each final projection query, Recall reads later chat events before selecting the
position for its conditional append. Ordinary reports update that position. A changed
Memory record or an ended turn still refuses delivery. Access and expiry checks follow
that incremental read. No refused append is sent again.

[Memory operations](../../../../libs/memory/operations/README.robot.md#operation-logs)
reports the same fixed reasons for reads and writes.
The [MCP handler](mcp.ts) parses the request in Models and checks the
signature with [the Memory verifier](../../../../libs/memory/tools/README.robot.md#signed-tool-requests).
Keep request consumption in Server and current access checks in Models.

The MCP preparation and execution handlers log `memory.tool_refused` with a fixed stage
and reason. They share the initial-load reason list. A conflicting evidence append has
the reason `evidence_conflict`; an unavailable append has `evidence_unavailable`.
Unknown errors become `unexpected_error`. The logs contain no raw error, request body,
fact text, signed pass or credential.
`memory.operation` records a fixed operation name, elapsed milliseconds and outcome.
It also times initial preparation, loading, release, permissions and each access confirmation.
The stage records contain no facts, identities, signed passes or raw errors.
It separates tool preparation, the signed access check, loaded facts, turn confirmation, command history,
save command, database lock and append. `lock_wait` records the wait for the database
lock. The database-lock total includes the work done while holding it; the other stage
totals show that work separately. A failed operation
keeps its original error and logs only the fixed refusal reason.
`MCP context unavailable` is recorded as `mcp_context_unavailable`, including when
wrapped by the generic Memory refusal. The log contains no exception text.

Renewal is settled at its final access check's read. Correct or Forget saved after that
read is ordered after renewal and enforced at the next confirmation. Renewal releases
no memory text. The dispatch and renewal tests prepare the event-history cache before
checking incremental read positions. A separate cold dispatch test checks that its first
scope history read uses the longer preparation deadline and that final access still
checks the later rows before releasing a call.

The [Remember contract](../../../../docs/process/p4-15-pr4n/README.robot.md) records native
write qualification checks and original agent-command status without resubmission.
Remember allows ten seconds for preparation and five seconds for its signed write,
including final confirmations. Its database lock wait allows up to one second within
that original write deadline. These bounds cover the measured 3,194 ms preparation
median, 6,084 ms maximum, 99–100 ms acquisition and repeated final checks.
Remember reads the tool policy once within its original signed access check. Later
confirmations check its expiry and saved changes, alongside live permissions. A changed
tool rule or publication still refuses the write. Separate commands read policy again.
Remember uses `rights.confirm()` after loaded-reference validation and as the event
store's final append check. This checks later turn, Stop and computer events alongside
the original access positions and deadline. Full chat and saved-fact history stay outside
the short authority check. The backend tests hold the real PostgreSQL command lock,
save Stop or a replacement generation, then release the lock and require zero writes.
Separate cases save those events just before the append check. Local callers remain
registered in all four cases to represent delayed withdrawal.
Remember reads later chat changes before its final full access check. The signed check
at the start supplies the earlier decision. The final check still runs before saving,
at the append and before returning a receipt, with the original deadline. Correct and Forget keep their
existing checks before and after the chat read. A saved Stop after Remember's append
withholds its receipt, even when the fact was saved successfully.

The [Correct contract](../../../../docs/process/p4-15-pr4o/README.robot.md) extends the same
private offer to Correct. The backend checks deployment qualification before saving and
at append, alongside full turn confirmation with the original positions and deadline.
After saving, Correct repeats the qualification, membership and live-turn checks before
returning its exact text-free receipt. It keeps the original access positions and deadline.
A delayed save acknowledgement cannot release the receipt after access or the turn ends. Original-command status resolves a lost reply
without another revision. Public discovery still offers Recall alone.

The [Forget contract](../../../../docs/process/p4-15-pr4p/README.robot.md) extends these
checks to Forget, using the existing command, cleanup records and invalidation.
The exact accepted receipt says hidden and cleanup pending. Only later saved cleanup
evidence changes that status. Original-command reads do not decrypt values or create keys.
