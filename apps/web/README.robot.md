# Web

For people, read [README.md](README.md) first.

The [presentation choices](src/app/core/presentation.types.ts) read the
[shared statuses](../../libs/protocol/status/README.robot.md) from
`@opencrane/protocol-status`. Web also has local labels for work in progress.

Organisation settings → Integrations includes Web access.
The [domain list store](state/tools/access/web/web-domains.store.ts) uses the
shared protocol schemas and the [server’s domain setting contract](../server/README.robot.md#organisation-web-domains).
The blank list allows every domain; entries name exact domains. An uncertain save
requires reloading the saved list before another edit. Refused admin access clears
the field and disables edits. The screen cancels pending reads when it closes.
Read and save failures record only the operation and a fixed cause category or HTTP
status in the browser console. Reply bodies, domain lists and exception messages
are not logged. Both buttons use the shared primary and secondary button styles,
including the 44 px minimum height for touch controls.

Welcome and Workspace use `oc-chat-setup` with the latest chat context.
A saved welcome alone never opens the composer. A successful check offers a new
session at `/workspace?new=1`. Chat keeps draft text and confirmed file references
per session in page memory. Delivery evidence must load again before sending.
A confirmed send keeps later edits. Access loss clears all those drafts.

The private composer pairs each offered model with the source that pays for it.
The organisation remains the default. Each offer names one configured model per
source. Keep the account email and connection controls in Account.
The usage button beside the member's name follows the choice for this draft.
For personal use, show the smallest remaining percentage across fresh windows.
Use the same expiry rules as Account. At a limit, link to the provider's Usage
settings to redeem a reset only when the provider confirms one is available.
Offer an explicit switch when the organisation can pay. Neither action sends
the draft. For organisation use, open the member's live budget card with its
per-model amounts. Show the percentage they have used, since shared limits can
stop them even when they have spent nothing. A newer positive plan reading on
**Check again** retires a previous limit warning without submitting the draft.
A shared conversation has no personal usage control.

With a simulated provider, `GET /api/chat` can offer `chatGptTrial`. **Test my
ChatGPT plan** prepares one draft. Only Send posts it. After the matching assistant
turn reaches Done, the same open chat checks setup once. Only `chatGptPlan` in
the server response offers the tested model for a new choice. If still unconfirmed, use
**Check test result** or explicitly test another message after the turn ends.
At the organisation limit ordinary sends stay blocked. The trial or selected
plan includes `useChatGptPlan: true` and `chatGptPlanOfferId` in the message and
any manual retry. Store the offer ID shown when the member makes their choice
with that private draft. Shared sessions show no personal
account or payment control.

After a trial ends with `model_error` or a tested plan turn fails, the open chat
checks the member and conversation access once. Match `chatGptTrial.refusal` or
`chatGptPlan.refusal` to the conversation and the submitted turn.
Distinguish a confirmed limit, a temporary throttle, an unavailable usage check
and an uncertain reply. For `uncertain`, warn that ChatGPT may have processed the
message. Keep a tested plan selected. A failed trial requires a new payment choice
even if a separate test succeeds. While payment is the only block, show the
disabled draft for the matching refusal. Keep Send hidden. Restore the member's
text from the transcript only if the
draft is still empty. Files stay on the original message. A later send needs a
new command. An unavailable check leaves recovery pending for **Check again**.
Changing sessions discards the pending check. New consent requires a new choice.

When a plan send returns HTTP 403 with `personal_plan_refused`, the workspace drops
the unsaved command and checks `GET /api/chat` and the conversation’s latest history
page (`tail=1`). A different member or a refused read clears private state. A temporary
read failure blocks sending and offers **Check again**. Once access is confirmed,
the member can choose the current offer or reconnect in Account in another tab,
even at the spending limit. Checking again never posts the draft. A replacement
sign-in requires a new payer choice, even when the email is the same.

The personal draft has three prompts. Selecting one edits the composer without sending.
Browse apps opens My tools in a new tab. Account & budget opens the read-only account and live monthly
euro balance. Account reads the signed-in identity, membership and welcome step from
`GET /api/account` and displays the configured organisation name. See the
[personal settings contracts](src/app/features/account/README.robot.md).
The meter only appears for a known positive limit and known balance. It measures the
organisation’s monthly budget. A provider may enforce separate usage limits.

My tools filters the organisation’s apps locally. The Microsoft 365 and Odoo shortcuts
show individual matches or open an editable add-on request. A missing sign-in setup
shows Waiting for setup. Chat directs the person to view that app without promising Connect.
Opening Tool permissions first loads the person's Allow, Ask or Block choice for each tool.
It offers Ask and Block. Chat offers Allow once and Deny for the exact action,
and Block as a saved choice. Allow always is offered only when the admin rule is
Allow and the person's own choice requires Ask. The browser saves the personal
choice before sending the ordinary approval or denial command. An unconfirmed
save stops that second command. Both commands check access separately.
It uses the [personal settings contracts](src/app/features/account/README.robot.md)
for assistant consent. A [store for each panel](state/tools/personal/credentials/key-assistants.store.ts)
checks any outstanding selection before another save. [Tool permissions](state/tools/personal/tool-permissions.store.ts)
keep the last saved revision for each personal mode.
Chat’s personal-connection notice handles `assistant_not_allowed`
with a plain refusal and a My tools link, without displaying account details.

[My tools](src/app/features/tools/personal/my-tools.component.ts) opens at
`/account/tools`. Its [catalogue store](state/tools/personal/my-tools.store.ts)
lists the organisation's tools and the signed-in person's
status. The shared add-on panel uses a [store](state/tools/register/requests/addon-requests.store.ts)
for each visit so members can request tools and read their own outcomes. Owners and admins decide open requests in Integrations. The
[add-on API](../../docs/api/addon-requests.md) defines the saved fields and refusals.
Connect opens that tool's [personal account form](src/app/features/tools/personal/README.md).
The [key store](state/tools/personal/credentials/personal-key.store.ts) checks the original command
after a lost reply without reading or sending the key again. The
[sign-in store](state/tools/personal/oauth/personal-oauth.store.ts) checks the server and
profile when the member returns from the provider. An unavailable previous OAuth account
shows Needs your attention and Reconnect. Reconnect opens the same consent form;
a successful return shows Connected again. OAuth settings show the required
scopes before leaving for provider consent. The callback returns to Connected in
My tools; reload checks the original completion and keeps the reviewed consent link.
A refused start lets the person review permissions and start again. The
[personal OAuth API](../../docs/api/personal-oauth.md) defines the route contract. A chat link with
`?serverId=<id>` can open its connections directly. The [connection store](state/tools/personal/connections/tool-connections.store.ts)
reads the person's bounded profiles for that tool and its safe profile detail before a local revoke.
Unknown revoke replies retain their original change reference in session storage
for read-only status checks after navigation. See `src/app/features/account/README.robot.md` and the intercepted display receipt
under `docs/process/screen-p3-8-bearer/`.

The organisation History screen reads paged records and a selected record's
bounded evidence through the existing audit GET routes. It draws only links
returned by those routes. A failed read keeps dated loaded rows; access refusal
clears rows, detail and the organisation menu. The capture command is
`npm run visual:screen-p4-27-history`. The [history store](state/record/audit.store.ts) owns both requests and the
selected evidence. See `src/app/features/record/history/README.robot.md`
for the filters and reply rules.
Routine rows use the saved state for their list title. Details name each saved
routine event without showing routine instructions or output. Overview routine
attention opens `/org/history?reference=` only for a checked 32-character public
reference. The intercepted history and overview captures show both widths.

Command activity rows accept optional `preview` only from a member chat reply.
The transcript and Activity panel show the fixed label first. Expansion shows
the masked preview when one exists; older rows have no preview. The panel keys
its open row by conversation and activity id so another chat cannot reuse it.

## Folder guides

The Folders table below names the browser startup files and test helpers. The top-level
`src` folder and test folders have no README of their own. Other website folders have
short guides for people, linked from that table. These guides keep the
behaviour explanations moved out of the package overview.

## Upload refusal wording

`state/files/uploads/upload.ts` maps the upload response's fixed `reason` to plain UK English.
It reads reasons only for HTTP 400 and 415. Unknown codes and damaged responses
keep the existing status message; HTTP 413 and 429 keep their existing wording.
Retry upload keeps the selected file and request key.

`npm run visual:uploads-reasons` builds the app and checks each reason and retry with an intercepted API at 1280 and 390 pixels. Captures are
under `docs/process/uploads-reasons/`. This does not qualify a fresh installation.

## Browser behaviour

Use [the Protocol identifier check](../../libs/protocol/record/ids/README.robot.md)
for record IDs read from invitation links, search parameters, form fields or the current
tab. Validate a single ID after checking the expected path or number of parameters.
An accepted ID says nothing about which records a member can read.

The [organisation overview](src/app/features/organisation/overview/README.md)
uses its [store](state/organisation/overview.store.ts) to read ordered tasks
from `GET /api/org/overview`.
It keeps the last page through refresh failure and clears it on access refusal.
The intercepted screen capture is `npm run visual:p4-27-pr14`.

An own saved group message shows a child review action when the current assistant list
offers an eligible shared assistant. The server still checks authority. The review
POST binds the source event id, assistant and requested audience. People added after
the source message are left out of the first audience and later audience resets.
The dialog shows the returned participants, the checked paying group name and allowance.
If the group name cannot be checked, it shows a neutral label.
Assistant discovery has separate loading, failure and empty states, with a retry for
failure. Cancel and Escape
discard the review without sending a start. Start saves one request id in session
storage before posting the original signed review. An uncertain reply checks that
same id through GET; it never sends a second start. A stale or expired review needs
a new POST and resets the chosen audience. Access refusal clears review data and
the protected chat. The short status notice stands in for the later child summary.
`npm run visual:screen-p4-8-pr12a` captures the mention guidance and review at
1280 and 390 pixels using intercepted replies. It is not a live journey.

The chat start strip waits 15 seconds before using `dispatcherReady: false` to
explain assistant service maintenance. This allows the accepted 10–14 second
cold resume. The strip hides its rising timer during maintenance. A later live
`ready` frame restores the normal start wording; a ready computer removes the
strip. Both personal and team sessions use the same words. The browser fixture
`npm run visual:chat-maintenance` checks the strip at 1280 and 390 pixels after
a web build, with the dispatcher unavailable. It uses intercepted replies,
not a live stack.

Angular's disk cache is enabled locally and in CI. The fixture test runner builds
the development app once before tests start their own Angular servers.
This keeps cold compilation outside their existing startup deadlines.
The dev server excludes every `@opencrane/*` workspace package from Vite dependency
pre-bundling. Angular builds those packages into the application from the current
source, so an in-place update cannot reuse an old pre-bundled protocol schema.
`test/dev-server-config.test.ts` checks the list against the npm workspace patterns
in the [root manifest](../../package.json), including nested library packages.

Personal and shared-assistant sessions derive turn outcomes in
[conversation state](state/conversations/turns/chat-state.ts).
The conversation feed keeps `agent.turn_stop_requested` followed by the bridge's
`agent.turn_failed` report. A saved Stop request only gives a stopped outcome when
the failure reason is `stop_interrupted`, or `bridge_interrupted` from an older bridge.
`model_access_refused` shows “You no longer have access to this model. Ask an admin.”
as the turn outcome, live and after reload. It shows no generic “Reply failed” activity.
`model_output_limit` shows a plain explanation of the model response length limit.
The page suggests asking for a smaller reply. It does not show raw provider errors.
`model_error`, `model_output_limit`, `restricted_tool_refused` and `bridge_restarted` keep their failure
activity even after Stop. Show “Reply incomplete” for `model_error`. The lack of
a complete reply does not prove that the provider rejected the request.
The derived `stopped` state keeps partial text and shows no failure activity,
live and after reload.
Only a derived `failed` turn gets that activity. Old feed rows need no migration
or replay change. `agent.output_lost` without text keeps “Didn't complete · nothing
was repeated”. Human group chats use the separate direct-chat view and start no
agent turn. The [transcript tests](state/conversations/turns/chat-state.spec.ts) cover these cases.
`apps/server/test/conversations/turns/recovery-stop.test.ts` uses the real journal, runner and report writer to
check a saved Stop that never reaches the runner before restart. It checks the
transcript both as the failure arrives and after loading the saved rows again.
The Node test configuration includes the Node 22 promise types used by the report writer.

This Angular app provides the organisation settings shell, MCP register and Memory panel.
[The shared entry request](state/onboarding/entry.ts) to
`/api/onboarding/entry` chooses the next page after ordinary sign-in, a
confirmed invitation or a direct workspace visit. It returns only a destination.
An invitation can finish before its membership read is ready, so the page waits
for the workers without resending acceptance. It gives the membership worker up
to ten seconds to apply the change.
The [application root](src/app/app.component.ts) asks the
[navigation store](state/navigation/navigation.store.ts) to change the page
key on `popstate`. Angular replaces the [current page](src/app/navigation/app-page.component.ts),
ending its private reads and sockets. The [page store](state/navigation/workspace/app-page.store.ts) checks
progress before drawing `/workspace` or any page under it, including
on reload. A saved completion or skip keeps the address and its query as requested.
When only `/welcome` remains, `/workspace/direct` also stays open so that someone waiting
for a model can message a colleague. Survey and persona steps still take priority.
Other workspace addresses continue to follow the saved onboarding step.
A personal-message refusal with `reason: welcome_required` shows one sentence linking
to `/welcome`. It keeps the typed draft, discards the unsaved command and starts no
retry or queue. The saved chat's live connection still opens for reading.
A later send uses a new command id.
A 204 also keeps the page when welcome setup is off. On a 401 or 403, each page
handles sign-in or access from its own requests. If the check fails, the app
offers to check again before opening the workspace page. `app.component.spec.ts` covers
direct workspace visits.
If the session expires, sign-in is offered again. If membership is refused, the page
explains the lost access. `/welcome/survey` is a separate page without a chat composer. It reads
`/api/onboarding` and opens the first unsaved step. The name and optional pronouns
form sends one checked `save_step` command. Saving and skipping both wait for the full
confirmation before the page reads progress again or opens the workspace.
Step 2 reads `GET /api/chat/groups?limit=16` every time it opens. It uses the
returned group ids as read-only context and never follows `next`. A failed group
read blocks Continue; Try again only repeats that GET. Work text is trimmed and
checked against the event store's 1–4,096 UTF-8 byte and character rules.
Any outstanding group read that returns 401 or 403 clears the survey, including
after Back or a newer group read. Older successful replies cannot replace current
groups. If saving step 2 would clear saved steps 3 or 4, the screen warns and asks
for confirmation. If only the current group list differs from the saved list, it
explains the difference and asks before replacing the saved step. A confirmed save
reads progress again before showing what remains saved.
Back opens the previous step. Editing an earlier step clears later current answers.
An unknown save uses only `GET /api/personal/changes/:commandId`. A 409 rereads
progress while keeping typed answers in memory; 403 clears them. A failed initial
read offers another try or an in-memory draft. Before saving that draft, the page
reads progress again. If it finds saved steps, it shows them and requires the person
to keep them or choose to edit step 1 and review later steps. The page checks `/auth/me` even with saved answers.
A 200 reply with `authenticated: false`, or a 401 or 403, clears saved answers and form values.
Late replies from that load cannot restore them.
Step 3 saves direct, warm or formal tone, brief or detailed length, and a
citations choice. The grouped controls use arrow keys to move and Space to select.
Step 4 saves distinct choices from the three offered tasks and an optional own task
of at most 4,096 UTF-8 bytes. These are wishes only; they grant or install nothing.
Back sends no write. Changing style warns before clearing a later task answer.
After all four steps, the page links to `/welcome/persona`. That page creates the
first revision when needed, reviews its saved text and approves the current version.
The approved screen shows the server's saved time and links to `/welcome`.
The assistant conversation stays closed while the model check is pending or blocked.
A member can recheck without sending a message. An owner or admin can open model setup.
`/account` reads only
the onboarding `state` and links to the survey for `not_started` or `survey`.
No survey answer is stored in the address, console or browser storage.
`npm run visual:screen-p4-19-survey` uses intercepted replies to capture both widths.
`npm run visual:screen-p4-19-survey2` captures the work step and its save states.
`npm run visual:screen-p4-19-survey3` captures style, tasks, save states and completion.
The [server](../server/README.md) owns sessions and register truth. The register uses
authenticated HTTP reads; the workspace uses the authenticated WebSocket.
The browser retains the last successful register read only while access remains valid.
Chat approval cards use the server's `missingFields`, `canApprove` and `canDeny` values.
Only the requester gets decision controls. Just before sending, the browser checks the
current card by id and repeats the state, requester, field and decision checks. A native
refusal appears from `agent.native_consent_refused`
in the feed. Its details use `nativeRequestId`, the saved turn id, optional
`serverName` and the saved time. It has no tool call id or permission action.
A detail opening checks the feed again. Each opening has its own request number, so a
reply from a closed or earlier opening cannot change the current drawer. A failed
refresh keeps the last safe summary and says the check failed. A 401 or 403 clears the
transcript and any open details. `npm run visual:screen-p3-5-facts` captures desktop and phone
screens with example server replies.
`/org/integrations/:serverId/access/explanation?requester=&assistant=&tool=` sends
the strict API query names `requesterId`, `assistantId` and `toolName` after checking
the address. The [explanation store](state/tools/access/tool-access-explanation.store.ts)
parses the server reply with `toolAccessExplanationSchema`. A missing
grant reply has no sources, profile or policy details. A failed refresh keeps dated
rows dimmed. Any 401 or 403 clears them and cancels other reads. Name lookups are
left for a later part; the page uses generic person and assistant names.
Finished chat approvals show saved decision, use, expiry and end times. A used
approval stays one collapsed line; its reply or uncertain result and Check status action
are in the drawer. The drawer lists requested, decided, each used, and ended
times when the server has them. An approved retry keeps the saved uses visible while
its replacement permit waits to be used. Closing a session removes approval cards
and any open approval drawer; late replies cannot put them back. Expiry uses the
original expiry time on the line and labels the saved end time “Expiry recorded”. Cancelled cards show the saved
fixed reason when present, or say that the record does not give one. A removed
tool grant uses a lock glyph without claiming whose grant it was. A cancelled
card whose turn stopped keeps its “Can't continue” review. The screen never
creates a missing time from the browser clock. `npm run visual:screen-p3-5-times`
captures five finished states at desktop and phone widths, plus a phone drawer.

`/workspace/conversations` reads the server's Recent list. `?section=archived` reads
Archived. Search stays in memory and uses at most 100 characters. Each request uses
20 rows and the returned cursor. A changed list reloads page one once. Temporary
failure keeps loaded rows and offers a read-only retry. A 401 or 403 clears them.
Links use each row's mode to open the workspace or direct chat. A saved link missing
from page one searches Recent, then Archived, with up to five 50-row pages per section.
If either list changes during the search, it starts again at Recent page one once.
A second change offers Retry. An exhausted search shows the generic unavailable screen;
an outage can be retried.
The direct and group chat header shows Archive or Unarchive only when its current
server list row has `joinEventId` and `archivePosition`. It posts one `archive`
state command with that row's join, choice and expected position. A 200 receipt
reads the change once. `applying` keeps the pending command and offers Check status.
A lost reply or 425/503 keeps the same id and body; 404 offers a same-body retry.
409 reloads the list and selected row before another choice. 400 drops the command.
401/403 clears the chat and pending command. Late replies from another chat are ignored.
Recent, Archived, Back and chat selection stay blocked while the archive command is
unresolved. The original command id and body remain in memory for Check status and a
same-body retry after 404. A `current` status releases the command when the server row's
archive position has reached or passed the event sequence, even if a later device choice
has changed the value again. The header and tooltip use the saved group title.
The archived transcript line is a page notice, not a saved message or unread item.
The assistant workspace header does not yet have this control.

Direct, group and assistant transcripts use the shared
[read marker](state/conversations/history/read-marker.store.ts) after rendering caught-up messages in a
visible tab, while the transcript is near the newest message. Only
saved `message.posted` and `agent.message_completed` rows qualify. The command uses the
current list row's `joinEventId` and saved read position; local rows and other streams do
not qualify. One POST runs at a time. A lower list position cannot lower the confirmed
position for that chat and join. An uncertain reply keeps its id and body. The next read
attempt checks the original change GET once before sending again; a 404 retries the same
body. Conflict reloads the selected list row. Denial clears the page. Selection changes
abort a pending read. Read ids and positions remain in memory only.

Both open transcript pages clear protected content on a refused history, list or status
read, or a socket refusal. The direct/group page also clears after a refused read save.
Both pages also clear on a bare WebSocket close with code 1008 and do not reconnect that socket.
Code 1013 with reason `rate limit` uses the existing reconnect backoff. Both pages
keep the selected chat, saved rows, draft and last applied event position. Direct
and group chats read missing history before subscribing again; agent sessions
subscribe from their last applied event. Recovery never resends a message or tool
request. Repeated events do not add duplicate rows.
The direct/group connection effect watches history readiness before starting
catch-up. This lets it subscribe when that read finishes even while an uncertain
send keeps its existing notice on screen.
The [socket service](state/connection/websocket.store.ts) and
[connection tests](state/connection/websocket.store.spec.ts) use the same
[factory](state/connection/socket-factory.ts) as direct chat and the account card.
[Conversation subscriptions](state/conversations/direct/updates/direct-update.ts) use the same
request fields for assistant sessions and direct chats. Each screen chooses when to
subscribe and passes its current conversation id, last visible position and generation.
Only the current socket can emit live messages. Reject binary frames, invalid JSON
and invalid `serverMessageSchema` data before delivery. The schema checks the complete
chat row before an update reaches either chat. They use the checked row without
mutating it. Malformed frames preserve the last accepted position and do not trigger
a reconnect. HTTP history keeps its own `chatFeedSchema` check.

The connection, direct-chat and workspace tests exercise CloseEvent delivery,
replacement sockets, retained state and refusal after the reconnect wait. The
direct-chat and workspace scenarios run at 390px and 1280px, with the width set
before mounting each page. They also check a refused read during the wait at both widths.
A real 1008 or refusal still clears protected state and ignores late history and socket
replies. A refused read during the wait also cancels the reconnect timer.
These are source tests; fresh-install qualification is NOT RUN.
The workspace clears its address selection and
aborts an upload. Its revision prevents late list and history replies from restoring
content. Assistant-session read markers remain for the next part.
`npm run visual:screen-p4-6-read` captures the two lock screens and an open
group chat with a checked read body at two widths using intercepted API replies. The
phone check measures each header action's full box and the lock notice after rendering.
The [audience store](state/tools/access/tool-audience.store.ts) checks the original
permission change by ID after a lost reply. The
[confirmation store](state/tools/publication/initial-review-confirmation.store.ts)
checks the complete audience separately. Both use the
[tool access checks](../../libs/protocol/tools/access/README.robot.md).
Closing an editor cancels its own reads. A refusal clears protected details
before notifying the containing page.

The Integrations register searches and filters its saved rows. Both screens use the
[register API](state/tools/register-api.ts) to fetch the list and check the
[register contract](../../libs/protocol/tools/register/README.robot.md). Each store handles a
refusal before reading the body and ignores results after the page closes. The
[detail store](state/tools/details/integration-detail.store.ts) reads the register first, then reads the matching server's tool policy. It shows a server row as soon
as the register read succeeds. A failed list refresh keeps the row, says that availability
was not checked, and hides that message while another refresh is running. A 401 or 403
clears the register and detail page before showing the shared access-lost message.
`/org/integrations/<id>/changes` uses the detail page's two reads and refresh handling.
It accepts ids matching `[\w-]{1,200}`. The policy's saved catalogue snapshots supply
added, removed, schema-changed and details-changed rows. Missing or equal snapshots show
no counts and block review because the page cannot show a complete comparison. A hold
alone does not mean tools changed: the banner and facts say so only when the saved
snapshots have different catalogue digests. An unavailable check stays labelled as paused. A missing
or invalid saved definition also blocks review. The [field comparison](state/tools/comparison/tool-review-value.ts)
ignores object key order and checks array order, including nested fields. A boolean
schema and a missing field are distinct. The original catalogue digest and tool
revision still decide whether a review is required. Each available full definition is shown
in an expandable, escaped view beside the short comparison. Descriptions
are limited to 300 characters; changed input fields show their types and limits, with at
most ten fields and 180 characters of detail per field. Titles, annotations and metadata
are also bounded. A failed tool policy read shows a visible notice. It hides Review tools
until a policy has loaded, or labels retained comparison rows with their last check time.
An expired catalogue says that calls stay paused. The changes page posts the exact
catalogue digest, policy revision, connection, account mode and every tool choice to
`POST /api/org/integrations/:id/review`. A new tool is Block. The next POST to
`/:id/publication` uses the review receipt's sequence for both `expectedSequence` and
`reviewRevision`. Review and publication receipts use global event positions. They must
advance, but unrelated grants and other events can leave gaps. The browser never adds
one to a policy or review position. Both commands retain the server's expected-position
check, so another policy change still returns 409. `review-changes.spec.ts` covers
non-adjacent receipts; the server integration tests cover gaps and conflicting writes.
An unknown drift review needs a fresh detail read; there is no review
status endpoint. An unknown initial review keeps its original id and stays uncertain
until its status can be proved. An unknown publication checks only
`GET /api/org/integrations/changes/:commandId` for its original command. The command id
is saved in session storage before the POST, keyed by server, so reopening checks that
original change before offering another decision. An unknown or deadline publication
reply with a change reference keeps Check status available. A 409 needs a fresh read.
`GET /:id/publication` supplies current progress. An older intent whose review revision
is behind a drifted policy does not block the new review. A saved command reference is
checked against its original change first. A matching reply releases it if the command
is confirmed or its publication belongs to an older policy revision. An uncertain
command for the current revision keeps Check status. Invalid saved references are
removed before any request, and access refusal removes a saved reference. Only a
matching change reply can confirm a pending publication. Publishing never restores
old approvals.
The check-start API and dated restored view are unavailable here. Run
`npm run visual:screen-p3-7-drift` and `npm run visual:screen-p3-7-drift2` for
intercepted desktop and phone captures.

The [installation screens](src/app/features/tools/installation/README.md)
own separate [stores](state/tools/README.md) for the selected source,
registry search and package registration. `McpInstallStore` keeps an uncertain
remote address in `sessionStorage` under `mcp-registration`. It follows the
original address or an explicit server ID. `HostedInstallStore` follows the
package command ID in memory, then the returned server ID. Its expiry timer
ends when the screen closes.

The register’s Add action opens `/org/integrations/new?source=catalogue`. Only submitting
the name calls `GET /api/org/integrations/registry?search=…`. A result fills the editable
HTTPS field. The admin must still submit that address. Earlier lookups are cancelled on
edit or source change. An unresolved registration takes priority on return. A confirmed
discovery clears its saved address, so the next Add opens search again.
The direct add page accepts a remote HTTPS address and follows discovery status. It also accepts
a hosted package only as a sha256 digest locator, one supported Linux platform and a
public upstream host and port. It posts one command id.
The hosted admission page renders the admission GET's checking, rejected, unavailable,
admitted and expired statuses. It shows the four dated verdicts and maps recognised
refusal reason codes to plain text. Unknown codes get a generic explanation. A rejected
package can return to the editable form for another digest. An unavailable scanner
offers only the admission status GET; there is no check-start request. Continue remains
disabled. Choosing another version returns keyboard focus to the new image field. A
401 or 403 clears package details only when it belongs to the current request; an old
status reply from a previous package cannot erase a newer registration or its result.
The intercepted checks and captures for the refusal and unavailable states
are in [the second admission receipt](../../docs/process/screen-p3-6-admission2/receipt.md).
The browser checks each encoded `xn--` host label by decoding and re-encoding it.
The decoded label must contain a non-ASCII letter, mark or digit and no other
characters except letters, marks, digits and hyphens. This catches a Chromium URL
case that the server rejects before the browser sends a command.
An uncertain POST keeps the command id
and reads `/api/org/integrations/changes/:commandId` without posting again. Once the
server id is known, Check status reads `/api/org/integrations/:serverId/admission`.
The page shows the returned queue time and each check's verdict and date. It updates
passed rows and the summary when the earliest check expires, even without another read. A failed read
remains unavailable; 401 or 403 clears package details and ignores older replies. Four
current passes still leave Continue disabled because discovery is unavailable. The
intercepted browser capture and checks are in
[the admission receipt](../../docs/process/screen-p3-6-admission/receipt.md).
When discovery
returns an inventory, the page links to Tools & access. That page saves a changed tool
mode once. If its reply is lost, Check status reads the saved modes and never sends the
save again. A saved tool policy stays visible until the server replies with new modes.
Connected state and access grants remain unavailable until the server provides those details.
People & groups reads flat group rows from `/api/groups`, validates them through
the shared protocol package and creates groups through the same-origin API.
[GroupDetailStore](state/people/groups/group-detail.store.ts) holds one group's
membership review, pending request and status. The screen keeps the opening
button for keyboard focus. The separate
[search store](state/people/groups/group-search.store.ts) lives for as long as its
panel. It searches `/api/members` after a 250 ms pause with at most 100
characters, an empty `after` cursor and a limit of 20. Show more follows `next` and
removes repeated ids. The add command uses a new UUID once. A pending addition blocks
other adds and removals. The page hides Check status and resend while an add POST is
running. Check status reads only its original command id after the POST settles.
A 404 offers an exact same-body resend, with one POST at a time. A confirmed
addition rereads the group after both content and IAM are current. A denied
search clears the group and late results; a temporary
search failure keeps the group on screen.
[PeopleStore](state/people/people.store.ts) lives for the directory visit.
It holds group creation and the selected tab. Each visit to Members creates
a fresh [MembersStore](state/people/members/search/members.store.ts) for search and paging.
The default Members tab reads `/api/members?q=&after=&limit=20`. Search starts a new
page, and `next` loads more rows. Directory and member detail reads retry only
HTTP 425 with `{ status: 'access_applying' }`. They retry up to ten times, 500 ms apart,
within ten seconds. [Protocol](../../libs/protocol/people/members/README.robot.md#member-reads)
checks this reply, change conflicts and removal receipts. Leaving the page
cancels the read. On the first applying reply,
the Members tab clears earlier rows, counts and invite access. It starts again at
the first page and shows data only after a successful read. If either limit ends the
wait while access is still being set up, the tab offers **Check access**.
A request generation
drops older successful and ordinary failed search replies. Any live 401 or 403
clears member and group rows, closes the tabs and stops later replies from showing
names. Member rows are read-only in this part.
Each member name links to `/org/people/members/<id>`. The page creates one
[MemberDetailStore](state/people/members/member-detail.store.ts) per visit. It holds
both command IDs privately so a role change and a departure cannot overlap.
The screen passes in the member ID and a callback that focuses the access
notice. Leaving the page cancels the requests and any pending focus timer.
The store reads the member
first, then `/api/members/<id>/access` only for a full admin detail. A minimal
header never triggers the access read. A refused read clears all detail, including
late replies. A 404 from either read also clears the whole page. Temporary failure keeps
loaded data and offers GET-only retry. Member and access load times stay separate when
only one read succeeds. Grants use three columns on desktop and labelled cards on phones.
Tool explanations are not shown in this part. Screen captures use intercepted reads;
see [the receipt](../../docs/process/screen-p4-3-detail/receipt.md).
The Members read also supplies `permissions.invite`. When true, People & groups shows
Invite people. The drawer always requests `personalAssistant: provision`; it offers
no assistant choice. Older saved invitations with `none` remain readable.
[InviteStore](state/people/invitations/invite.store.ts) owns the draft, the two IDs
and status checks. [DialogFocusStore](state/people/dialogs/dialog-focus.store.ts)
keeps the opening button separate from the request for each review.
The drawer passes in permission to invite and handles focus
and copying. The store checks the email with `/api/invitations/identity`, creates
one invitation command and reads `/api/invitations/:memberId/command-changes/:commandId`
for the link and exact expiry. A lost create reply keeps both random ids in memory and
offers GET-only Check status on the Invitations tab. The tab's list remains unavailable.
The operator sends the link. The [invitation store](state/people/invitations/accept/invitation-join.store.ts)
for `/join/:memberId/:invitationId` checks the session
via `GET /auth/me` and returns to the same path after single sign-on. It posts
the two IDs, display name and a command ID to `POST /members/join` only when the
person presses Accept invitation. Both requests have a ten-second deadline.
If acceptance returns HTTP 401, the page explains that the session has expired
and offers sign-in with the same invitation return path.
After an uncertain reply the person can retry with the same display name and
command ID. When the provider session is old, **Sign in again to accept**
asks the provider for fresh authentication and returns to the invitation.
A wrong account sees a sign-out action. `invitation-join.component.spec.ts` covers
these paths. Closing the invite drawer discards its draft.
Access refusal clears it before reading the response body and late replies
cannot restore it.
`?tab=groups` opens the existing Groups tab, including from group detail pages.
Group details link to a shared assistant draft at
`/org/people/groups/<id>/assistants/new`. The draft reads the owner group, listed groups,
`/api/assistants` and `/api/org/models`. It offers that group's active model and tool grants.
Review shows that selected resources also become available to people through the owner group,
while desktop access stays separate. `POST /api/assistants` records one assistant with its
owner group, fixed paying group, name and grants. The server assigns its computer later.
The list shows the returned lifecycle and busy fields. This API has no failed-provisioning
retry, add-computer command or queue count. A lost computer is not shown as a failed create.

## Test dependencies

The test helper exports only `transcript`. Recovery tests live under `apps/server/test`,
so checking browser tests no longer loads the server and computer source.
The package declares ECMAScript modules so Node can load the helper with the server's
existing strict TypeScript settings.

## Entrypoint and usage

[src/main.ts](src/main.ts) bootstraps the standalone application.
From the repository root, with the server configured and running:

```sh
npm run dev -w apps/web
```

Open `http://localhost:4200/org/integrations`; `/org` also opens this implemented page.
`/org/integrations/<id>` shows four separate facts for a registered server. It does not
read the tools route for an id missing from the register.
Organisation navigation is Overview, People & groups, Models & providers, Spending,
Integrations, Routines and Change history. People & groups reads the flat group list,
shows read-only group details and lets Owners and Admins create groups. Overview and
Routines show explicit availability states until their screens are built. Desktop uses a
220px sidebar; phones use the shared modal menu. Back to workspace opens `/workspace`.

The member detail page opens a departure drawer for a non-owner when the detail reply
allows removal. GET `/api/members/:memberId/departure` supplies the reviewed access,
shared work, version-specific routine and connection states, retained history and
`memberSequence`/`reviewRevision`. The review lists organisation and group membership
separately from resource access, shows any recorded personal computer and says removal
cannot be undone. The Remove
button requires `complete` and `permissions.remove`, with no unresolved shared work.
POST `/remove` sends only
`commandId`, `expectedSequence` and `reviewRevision`. A lost reply keeps that command id
for GET `/changes/:commandId`; 404 does not permit a second POST. Conflict reads a new
review and uses a new command id for any later removal. Refusal clears all protected
detail. A confirmed removal closes the drawer and replaces the member detail with the
removed outcome. Removal ends access at the saved event; IAM and content progress are
separate. The current status route has no clean-up field, so the outcome says that
computer clean-up has not yet been reported. `npm run visual:screen-p4-3-departure`
captures intercepted desktop and phone states in `docs/process/screen-p4-3-departure`.
The role modal starts from a detail reply with `permissions.changeRole`. It sends
`commandId`, `expectedSequence` and `newRole` to POST `/api/members/:memberId/role`.
After a receipt, GET `/changes/:commandId` checks content and IAM progress. An unknown
reply stays tied to that id and offers GET only. A current result refreshes the member;
a minimal reply clears email, groups and access. A 401 or 403 from the role POST,
status GET or member reread clears the whole page, even after Cancel. A final outcome
allows another role choice on the same page. A pending role command blocks removal;
a pending removal blocks a role command. The pending command keeps Check status.
`npm run visual:screen-p4-3-role` captures the role states with intercepted replies.
`/org/states` renders the shared state vocabulary for development and visual checks,
but is not a navigation destination. [F3 source receipt](../../docs/process/f3-org-shell/README.md).
The [local proxy](dev/proxy.conf.json) forwards `/api`, `/auth` and `/ws` to port 8080.
The [register store](state/tools/register/integration-register.store.ts) keeps the
last successful read during a failed refresh. A refusal clears the rows,
search text and timestamp before moving focus away from the list.
The store reads `/api/org/integrations`, leaving `/org/integrations` and the
other `/org/...` paths to Angular page navigation.
Configure the provider callback and server `OIDC_REDIRECT_URI` for the browser origin,
including `/auth/callback`. Local HTTP development requires local-only cookie settings
as described in the [server README](../server/README.md).
The browser uses same-origin auth and WebSocket URLs; no credentials are built into assets.

`/workspace/direct` opens the [human chat screen](src/app/features/conversations/direct/README.md).
Its [page store](state/conversations/direct/page.store.ts)
owns the selection, socket subscriptions and requests for one visit. The
[history store](state/conversations/direct/history.store.ts) checks the selected chat
and access after each read. A [list refresh](state/conversations/direct/rows.store.ts)
cannot undo a later participant event. The screen handles the address, keyboard
focus and scrolling. Leaving the page aborts outstanding identity and history
requests. A late identity reply cannot start a directory read after sign-out.
Each selection has a revision. After waiting for history or assistants, the
page checks the revision, conversation id and access before starting a group
review lookup or asking the screen to focus the composer.

Direct chat reads `/api/chat` for the current
member id, `/api/chat/colleagues` for joined-colleague search, `/api/chat/groups`
for groups the member belongs to, and `/api/chat/groups/:groupId` for a current
member snapshot and team position. It creates a direct conversation with
`{ id, conversationId, mode: "direct", colleagueId }` for one colleague. Several
colleagues or a reviewed group use `{ mode: "group", participantIds, groupId?,
groupSnapshotPosition? }`. A person selects at most 96 other members, so the creator
and audience never exceed the server limit of 97. The snapshot position is sent with
the first create; a conflict tells the person to choose the group again and review it.
No create request happens while the person is still choosing recipients. The first
message gets a separate request after access is applied. The server encrypts the text
and records it as a human message. The screen never sends a turn, stop, assistant,
memory or model request. A lost reply keeps its command id and uses
`/api/conversations/:id/changes/:commandId` for a status read. Unknown status never
causes an automatic resend. A 401 or refused history read clears names, the draft
and transcript, then focuses the access message. The screen subscribes to the
conversation feed after loading history and resumes from its event position after
the existing WebSocket service reconnects. Repeated positions are ignored.
Group rows from the same conversation list open in this transcript. They use the same
100-row history paging, last-position socket resume and send-status checks as direct
rows. Each group message names its stored author id, using a colleague display name when
the current colleague read knows it. A successful append is labelled Saved; the screen
does not claim delivery. Group messages are plain text, including literal `@agent`, and
the group transcript has no assistant controls. Direct and group drafts stay with the
conversation where they were typed. A 403 reply to a message clears the transcript,
drafts, people and pending messages. On a phone, the screen closes the conversation menu
and focuses the unavailable notice. A missing or removed conversation link says the
chat was not found and leaves the authorised chat list available. Selecting a listed chat
opens it from that state. Late replies cannot restore cleared content.

The [close review](state/conversations/controls/close-review.store.ts) stores
`opencrane-pending-close` in this tab. It checks the saved conversation and
command ids with a GET after a lost reply. Only a matching
`conversation.closed` receipt confirms that lookup. Loss of access clears the
pending request. The workspace and direct chat each own their review.

A group member can ask a shared assistant to work on their own message.
The [child review](state/conversations/direct/review/child-review.store.ts) checks
the assistant list, signed review, payer group and status with Protocol.
It withholds a payer name when the group reply is incomplete. The browser
stores only the member, conversation, source message and request ids in
`opencrane-child-request`. The same member can check that request after a
lost reply. Changed access on a 409 `review_stale` requires a fresh review.

The recipient picker shows up to three chips. When more people are selected, Review all
opens a full-screen native dialog with every recipient. The dialog starts focus on its
heading. Back to recipients closes it and returns focus to its opener. The chips wrap at
phone width, and each remove button has a 44px target. Group choices load in pages of 50
using the server's `next` cursor. The [recipient store](state/conversations/direct/recipients/recipient-picker.store.ts)
checks the live group choice before reading a reply and after checking the returned members.
A stale reply or refusal cannot replace a newer selection. Closing the picker cancels both
reads. The picker and composer count the sender once, allowing 96 individual recipients or
97 members in a reviewed group. A selection of more than three people cannot be sent
until the full audience has been opened for review. A group snapshot cannot be edited in
place; choosing it again reads a fresh snapshot. A blank
search says when no people match, and group-list failure leaves colleague selection
available. Choose an assistant opens the existing private-session picker. If people
are already selected, the picker refuses that choice and keeps the draft.

## Contract and verification

Angular discovers both `*.spec.ts` and `*.test.ts` under `src/` and `state/`.
Its test builder resolves patterns from `src/`, so the sibling folder uses
`../state/` in `angular.json` and on the command line. Both TypeScript projects
resolve paths from the Web folder. Keep tests out of the application build.
The root Vitest runner covers Node tests in `apps/web/test/`. Angular supplies
the browser and TestBed for [store tests](state/README.md).

Run `nice -n 10 npm test -w apps/web -- --list-tests` to check discovery.

The client validates the register response and incoming messages with
[protocol](../../libs/protocol/README.md).
Register refresh failures keep old rows and their load time visible. A retry after a
failed first read never shows the empty-register message or zero counts. The refresh
button stays in place and keeps keyboard focus while retrying. Detail refresh keeps its
facts and policy visible until a new tools reply arrives. It hides an old failure notice
while retrying and moves focus from a message-state Refresh button to the header Refresh
button when the row appears. Clear search returns focus to the search field.
Refusal clears protected rows before any response body is parsed. Non-admins see that the
Owner or Admin role is required. Adding a remote MCP server uses `/org/integrations/new`;
discovery and tool review retain their existing API flows.
Socket closure updates state and schedules reconnect with jitter;
there is no durable outgoing message queue. Sign out uses a native form POST to
`/auth/logout`; the server sends a 303 navigation to Zitadel. Page JavaScript never
reads a logout URL or ID token. Zitadel signs out all accounts in that browser,
returns home without a chooser and requires credentials on the next sign-in.
That next sign-in may first show a remembered-account selector. Page navigation ends the
current socket; the shell does not explicitly disconnect it first. The server checks
the session and Origin on every WebSocket upgrade.

```sh
nice -n 10 npm run lint:web-types
nice -n 10 npm run typecheck -w apps/web
nice -n 10 npm run build -w apps/web
nice -n 10 npm run test -w apps/web
nice -n 10 npm test -- apps/web/test
```

Root lint checks both explicit and inferred `any` and `unknown` in Web. It loads
the Web compiler for the app, Angular tests, Node tests and live view fixtures.
At a network boundary, pass the operation's validator to the reader and return
its checked output. See the [onboarding reader](state/onboarding/requests/onboarding-reply.ts).

The Angular suite covers components, messages and reconnect timing; the root suite
checks theme contracts and drives Chromium through the dev proxy into the real server,
PostgreSQL, NATS and OpenFGA register path. Both suites are needed. A real provider
sign-in journey on a fresh silo is not qualified by these tests.
The build produces static assets in `apps/web/dist/web/browser`; serve them with
same-origin `/auth` and `/ws` routing and TLS in a deployment. The app needs no server
filesystem or database permission. Reload discards local UI state and reconnects;
the chat workspace reloads durable history from the bridge projection.

Dependencies are Angular, RxJS, tslib, the shared protocol schemas and self-hosted
DM Sans/DM Mono font files from Fontsource (OFL-1.1). Playwright is build-time only.
See the [repository architecture](../../README.md) and [plan](../../plan.md).

`ChatSessionStore.select` derives the composer default from the authorised row's
`assistantKind` through [session defaults](../../libs/protocol/conversations/main/src/session-defaults.ts).
That helper calls the
shared event-library configuration with memory disabled. Personal sessions default
to memory-free; shared assistant sessions default to restricted. Turn admission
checks deployment qualification and the requested mode separately.

The member picker lives at `/workspace/shared`. Its
[session store](state/conversations/shared/shared-session.store.ts) lists only
non-retired assistants with `canStartSession`. The picker asks the member to confirm
the assistant's fixed paying group.
It creates a private session with `POST /api/conversations`, using one command id,
conversation id, assistant id and the same payer id. After a lost reply, Check status
reads that command's change route and never repeats the create. Only a member's
explicit retry can resend those same ids. The store checks a positive append position
and matches the conversation id, command id and `conversation.created` type. Both
content and access must be current. Closing the picker cancels pending reads
and prevents late replies from opening a conversation. A confirmed session opens
at `/workspace?conversation=<id>`. The transcript and payer id come from the authorised
conversation list. The workspace checks the payer's name separately. A reader can
watch a ready computer from the session. Uploads are unavailable for these sessions because this
create route does not accept them. Child delegation and child start status are not part of
these routes. Browser captures use intercepted replies and do not prove live access or
computer provisioning. [P4-7 screen receipt](../../docs/process/p4-7-screens/receipt.md).

## Ownership

The [ownership store](state/people/ownership/ownership.store.ts) for
`/org/people/owners` reads `/api/ownership`. The response lists current owner member
ids and display names, the ownership sequence, the viewer id and role, and whether the
screen is ready. Owners can enter a known member id as a proposed successor. The API
does not provide a member directory or candidate names, so the screen does not pretend
to offer a directory search. The server checks that the successor is an active member.
The review shows the names returned by the owners read and the entered id.

Transfer sends one command with action `transfer`, a fresh command id, the sequence
from the read, and the successor id. Step-down sends one command with action `step_down`
and the same sequence check. Confirmed events are `ownership.transferred` and
`ownership.stepped_down`. [Protocol](../../libs/protocol/people/ownership/src/ownership.ts)
checks the event data for that action. A malformed receipt leaves the original
request unconfirmed. Each pending change is one record kept separate from the review draft.
While a command is applying or its reply is unknown, the screen disables another
ownership change. A 200 receipt is followed by read-only status and owner reads before
the screen shows the confirmed owners. A lost reply says that the change may or may not
have been recorded, shows the command id and offers GET-only status checks. A 404 says the
server has no record yet; the first request may still arrive. Refreshing the owner list is
safe while the result is unknown. A 401 clears the owner details. A 400 says that nothing
was sent. The screen never repeats an uncertain POST. The server prevents transfer or
step-down from removing the last Owner.

The API does not report other pending ownership changes with actor names or start times.
It also does not expose group grants for comparing the successor's access. The screen
does not invent either detail. The screen explains all ownership conflict and refusal
reasons returned by the server. It names an inactive successor and keeps the typed ID in
**Choose another owner**. If the viewer is no longer an Owner, it refreshes the owner list
and removes the Owner controls. Other access refusals clear protected owner details.
Admins can read the owner list but cannot start an ownership change.

`npm run visual:p4-2-screens` captures the ownership frames at 1280, 390 and 320 pixels,
with reduced motion on and off. It checks overflow, live status count, target size and
text contrast. The receipt records the visible differences from PPL-30 to PPL-35.

## First owner

The [claim screen](src/app/features/identity/claim/README.md) creates a
[store](state/identity/claim.store.ts) for each visit to `/claim`. Its
`GET /auth/me` uses `cache: no-store`. A signed-out reply offers sign-in
with a return path of `/claim`. Invalid session data prevents submission.
The page clears the token input before `POST /api/silo/claim`. A second
submission during that request leaves the input untouched.
Only HTTP 201 with `status: claimed` opens the success view. A refusal with
`reason: no_session` restores sign-in. The page shows the general refusal message for
any reason the browser does not recognise. An uncertain result never confirms ownership.
The [page states](state/identity/claim.types.ts) belong to the current visit.
The [store tests](state/identity/claim.store.spec.ts) check the exact message
after a lost reply, a malformed reply or a conflicting HTTP status.

## Sign-in

Each [sign-in card](src/app/features/identity/sign-in/README.md) owns a
[SignInStore](state/identity/sign-in/sign-in.store.ts). Both this store and
[BrowserSessionStore](state/identity/browser-session.store.ts) check only the
`authenticated` flag through [Protocol](../../libs/protocol/identity/sessions/README.robot.md).
On a readable but invalid reply, the card focuses single sign-on. A tab
returning to private content instead ends delivery. A closed card ignores
late session results and cancels the welcome request and any pending timer.

`/` checks `/auth/me` and shows the SSO-first card or the current session with a
native sign-out form. A signed-out reply focuses Continue with single sign-on.
The email field is read-only and explained; it has no submit action.
`/signin/handoff` focuses Cancel and announces “Opening single sign-on…” for 2.5 seconds
before opening `/auth/login?returnTo=/`. Cancel returns home and stops the timer.
`/signin/rejected` never reads `/auth/me`. It selects one fixed message from the
reason lookup, focuses the heading and announces one polite status. Sign in again
opens the same handoff. No reason or session value is stored or logged.
The public `opencrane-org` meta tag in `src/index.html` starts empty. The package
and dev web servers fill it from `ORGANISATION_NAME`, escaping HTML attribute text.
`core/organisation-name.ts` reads and trims it for sign-in, the organisation shell
and the workspace, including the phone's session navigation. Empty or whitespace-only
names retain “this organisation” on sign-in and “Your organisation” elsewhere. A non-empty `?invitation=…` shows invitation copy but does not grant membership.
These views use one dog-eared card on the paper page at desktop and 390px widths.

`npm run visual:screen-p4-19-signin` builds the web app and writes twelve
intercepted-reply captures with a [receipt](../../docs/process/screen-p4-19-signin/README.md).
It checks card width and gutters, overflow, 44px controls, focus, Enter/Space Cancel
and the redirect timer. It does not run a dev stack or qualify real sign-in.
The earlier live journey is recorded in [sign-in evidence](../../docs/process/signin-evidence.md).

## Chat workspace

[Message formatting](src/app/features/conversations/markdown/README.md) renders assistant and member text through Angular templates,
never HTML injection. Member messages use `inlineOnly`: headings, lists and quotes
stay as typed, while code fences remain code and Mermaid stays source.
`markdown-parser.ts` handles headings 1–6, flat ordered and unordered lists, quotes,
paragraphs, backtick and tilde code fences, inline code, bold, italic, links and images.
Bare `https://`, `www.` and email addresses use the same destination checks as
Markdown links. Trailing punctuation stays text. External HTTPS and email links
open a new tab with `rel="noopener noreferrer"`. Relative app links and HTTPS links
on the exact app origin use browser history and redraw the requested page without
a document reload. Browser Back and Forward redraw the page too. Leaving a page
ends its reads and live connections and clears private replies through its existing
cleanup. Each new workspace page checks welcome progress again.
Bare and Markdown `/workspace/artifacts/` and `file:///workspace/artifacts/` paths
use the existing published-file lookup and preview output. Missing or ambiguous
names keep the unavailable-file note. Colleague chats share the inline renderer;
their pending-message navigation check also applies to internal message links.
HTTP, JavaScript, data and unknown schemes stay text. Code spans and code blocks
never produce links. HTML stays text. Links have visible keyboard focus and wrap.
Closed Mermaid code blocks load the MIT-licensed Mermaid package only when needed.
[The diagram renderer](src/app/features/conversations/markdown/diagrams/mermaid-renderer.ts) creates one sandboxed iframe without same-origin access. The
iframe sits off-screen so SVG labels still have measurable sizes. It loads the bundled library and its fixed local script, then applies a second
Content-Security-Policy that blocks all network loads before accepting source. The
first policy already blocks images, connections, fonts and external stylesheets.
The second also blocks scripts, including scripts from this website. The complete
browser bundle avoids later imports while drawing; it is larger than the former
flowchart-only lazy download and remains absent from ordinary replies.
If the page removes the iframe while the JavaScript module remains loaded, the next
diagram creates a new one. A failed start or drawing timeout also gets one fresh
attempt. Saved replies draw again when they mount after reload or when a person
returns to the chat.
`public/mermaid-renderer.js` is checked by TypeScript and ESLint. It initialises
Mermaid once with strict security, no HTML labels, fatal-only logging, suppressed
error drawings, 50,000 source characters and 500 edges. The secure list protects
all those settings and itself against reply directives. Image and icon properties,
image tags and CSS URL functions are refused before rendering. The browser policy
also blocks resource syntax that the input check does not recognise.
The component refuses source over 50,000 characters before loading the renderer and
rejects the library's maximum-text warning SVG. An unfinished fence stays as source.
The frame accepts drawing requests only from its parent window. Its sandbox gives it
an opaque origin, so each side posts with `*` and checks the sending window. The
workspace ignores replies for a different drawing. A matching reply without a string
image is a refusal. A late reply cannot replace a newer diagram. Startup and drawing
each have a 15-second timeout. The reply shows successful SVG as an inert image; refusals,
timeouts and drawing errors keep the original source with a copy button. The
component does not log reply text or change saved events. `a2ui` keeps its existing
unavailable placeholder. Citations keep opening the preview. Saved events and
streamed messages are unchanged.
Bold text can continue across a line break. Closing code markers allow at most three
leading spaces. More deeply indented markers remain code, including when copied.
The interactive placeholder keeps the `Ag` badge. Copy feedback stays with the same
code block when later text arrives, and disappears if that block's code changes.
Incomplete fences show their code while the reply arrives. Parsing reruns only when
that reply text changes. Copy failures offer another try without logging the text.
The component specs cover elements, hostile input, copy results, streaming and long replies.
`nice -n 10 node scripts/capture-chat-markdown.mjs` captures intercepted API examples
at 1280 and 390 px after `nice -n 10 npm run build -w apps/web`.
The [Markdown receipt](../../docs/process/chat-markdown-1/receipt.md) records the checks.
`npm run visual:chat-mermaid` builds the website and captures diagram images and failed
diagrams at both widths with intercepted API replies. Its images are under
`docs/process/chat-mermaid/`. `scripts/check-chat-mermaid.mjs` runs real Chromium
regressions for network isolation, lazy loading, protected settings, one-time
initialisation and limits. `apps/web/test/conversations/chat-browser.test.ts` runs it in browser CI.
The component tests also cover successive deltas, warning results, stale success
and failure, refused clipboard access, and drawing two replies again. The Chromium
check covers a removed or stalled renderer, saved replies after reload, and returning
from another chat at 1280 and 390 pixels.

Account also uses `chat-context` with `budget: true`. Its read-only monthly card
receives only the signed-in member’s totals and per-model use. It clears amounts
when the connection closes or access is refused. See the
[settings contract](src/app/features/account/README.robot.md).

After sign-in, choose **Open workspace** (`/workspace`). While the personal assistant
id is absent, `PersonalAssignmentStore` subscribes to `chat-context` on the authenticated
socket. It applies the signed-in member's assignment and closes that subscription
when an assistant is available. The draft buttons and shortcuts wait for the member
ID and the first successful session-list read. If that list read fails, retry keeps
the requested session address. Choosing a different session during a retry takes over
the transcript, and the list's loading indicator clears when the retry finishes.
Opening a draft stops waiting for the previous transcript and discards its buffered updates.
While the assistant is absent, the draft restarts assignment delivery on the socket
without repeating the HTTP context read or reloading the page.
Access loss clears the workspace; a late frame cannot restore it. Selecting an
existing conversation uses its normal subscription instead. Personal Agent sessions
use the real bridge's `GET /api/chat`, conversation commands and resumable `/ws`
feed. Only `agent_session` rows are shown. A new draft creates a conversation at
first send; message ids stay stable across explicit retries. Pending messages are
kept only on this page and the UI warns that reload discards an unsent draft.
No conversation content or credentials are stored in browser persistent storage.

Stop records `agent.turn_stop_requested` to ask the computer to interrupt the turn.
The transcript says “Stopping…” until `agent.turn_failed` or `agent.turn_completed`
confirms that the turn ended. After ten seconds without an ending report, the page
says “Stop not confirmed”, shows the turn as active and lets the person try Stop again.
A late ending report still sets the final turn state. Tool finishes still update the
transcript while it is stopping. Every new socket connection resets readiness before
the server replays saved rows and sends `ready`; replayed tool transitions stay quiet,
while new transitions after `ready` are announced. HTTP reads page through history;
realtime consumes every validated envelope, including several deltas in one zoneless
render. Access refusal clears protected content. The computer state announces wake
progress.

A budget stop row marks only its own turn. A turn that never started ends as stopped.
The notice test supplies a fixed time before its first status read, so the reset
boundary checks stay stable as calendar time passes.
The [notice store](state/models/spending/stops/budget-stop.store.ts) reads saved stop details
once when it appears, when the socket reconnects,
and when the first turn end report arrives. A queued stop has its own time, so an end
report still refreshes a failed or earlier read. Check status only GETs the original
conversation and turn. It keeps the reason visible while checking and after an unavailable
reply. Calls appear once in saved order beneath the reason. The `held` state means awaiting usage. The
`possibly_sent` state means the outcome is unknown. The `released` state means the
call was never sent. Only `charged` shows an amount, including a real zero.
Participant replies supply no amounts. An unavailable reply keeps the last saved status
with a warning. A 401, 403 or denied input clears calls, reasons and amounts. Older reads
cannot restore details after the conversation, turn or access changes. Two pending clicks
send one GET. A persistent polite status region announces checking, saved call statuses,
unavailable reads and access loss without moving focus. It never uses an alert.
Call details stay in memory and never enter browser storage or the address.
Changing conversation or turn clears them before its read finishes, even if that read fails.
The component tests hold replacement reads pending to check this clearing and reply ordering.
A `not_stopped` reply keeps the older generic notice because the saved row gives no scope or reset. A reset adds a dated line but
never restarts the old turn. `npm run visual:screen-p3-14-stop` captures both widths.
`npm run visual:screen-p3-14-calls` checks and captures WRK-43, participant, changed-status
and unavailable replies at 1280px and 390px with reduced motion. It uses intercepted chat
replies, checks wrapping, keyboard focus, 44px actions and the persistent reason. These
checks do not qualify a fresh installation.

The composer submits the text currently in its field. Enter does not wait for the
parent draft to reach the next render, and cannot submit an earlier draft.
Keyboard paths: Enter sends, Shift+Enter adds a line, Ctrl/Cmd+N opens a draft,
Ctrl/Cmd+Shift+A asks the personal Agent, Ctrl/Cmd+K finds a session. Native panel
and preview dialogs use Escape and focus restoration. Phones use a top-bar menu,
a docked composer and 44px targets. The panel starts closed below 1100px.

Run `NO_COLOR=1 npm test -- apps/web/test` for Chromium plus replay tests, and
`NO_COLOR=1 npm run test -w apps/web -- --watch=false` for Angular's unit suite.
`npm run visual:chat` regenerates the [comparison page](../../docs/design/chat/comparison/index.html).
[Reuse and deferred file transport](../../docs/design/chat/IMPLEMENTATION.md) records
attribution and the scope limits. The live dev-stack journey uses only the stub
provider and includes streamed text, Stop and reload through the shipped UI.

## Tool policy

[Policy state](state/tools/policy/tool-policy.store.ts) keeps drafts and the
pending command for one visit. The [screen](src/app/features/tools/policy/rules/tool-policy.component.ts)
reports input and restores focus. Each change needs a 200 reply and a
[checked policy](../../libs/protocol/tools/policy/src/integrations.ts) before it
can appear as saved. The [store tests](state/tools/policy/tool-policy.store.spec.ts)
cover a lost save and a refusal from an earlier read.

Tools & access lives at `/org/integrations/:serverId/tools`. Native radio groups offer
Allow automatically, Ask and Block. Saves need the validation connection returned by
the policy read. A 409 offers a GET to review current modes or discard edits. A lost save
reply keeps its command id in memory and offers GET-only status checks. Access refusal
aborts reads, clears the policy and focuses the shared access-lost heading. The four setup steps are Find an app, Check tools, Tools & access and Publish.
A tool without the required zero cost and approval details explains why it must stay blocked.
Publication, access grants and personal connections are separate decisions.

`/org/models?from=welcome` offers a fixed link back to `/welcome`. This is a navigation
hint only. It never supplies a destination, grants access or sends a provider command.
The welcome page reads the chat context again on return.

`/org/models` is Models & providers. Owners and admins can create provider connections
and save or replace their keys. The browser keeps one pending command per provider
and checks its original command id after a lost reply. Enter uses the same pending
guard as the save button. Key fields stay as typed after refused or lost replies
and clear after a 200 receipt. List status comes from the server status field.
Key saved times come from the saved fact and stay unchanged during refresh.
A confirmed change keeps its controls locked until the updated provider row has
been read, so a late reply cannot change another open dialog.
The Verify step posts only `commandId`, `expectedRevision` and `action` for
reachability and skip. A priced test adds the model, price table id, reserved euro
cents and explicit consent. The provider id belongs only in the URL. Consent is
one quote record and clears before sending, when its result arrives, and when a
quote, step or provider changes. An unfinished or unknown test keeps its original
command locked; Check status sends one GET and never starts a new paid request.
A fresh visit restores this lock from an unknown model-answer fact returned by
the server. A settled result hides the paid controls until Test again is chosen;
the consent box then starts unticked.
Only pass, fail, skipped or budget_refused settles that UI lock. Budget refusal
uses the blocked state; unknown outcomes use the question mark state.

Model selection is unavailable for Anthropic. Next continues without sending a
model-selection command. OpenAI writes model choices
only when the set changed. A 403 command refusal rechecks the provider list and
clears the page only if that read also refuses access. A 404 create or key status
read offers Start over; it never starts a new command by itself. The person types
a key again after choosing Start over. An unknown paid attempt has no Start over.

[Models](state/models/providers/model-registry.store.ts) and
[OpenAI in Spending](state/models/providers/org-openai-connection.store.ts)
each create their own setup store. The [page store](state/models/providers/provider-page.store.ts)
keeps list reads, pending commands and access checks together. Its
[visit stores](state/models/providers/visit/README.md) own the writable signals.
Screen controls retain read-only views throughout setup and recovery.
[Key changes](state/models/providers/provider-key-changes.store.ts) handle
creation and write-only key saves. Both screens use the same
[verification code](state/models/providers/provider-checks.store.ts).
[Controls](src/app/features/models/providers/elements/provider-controls.ts) handle focus
and cancellation. Closing the screen during a paid test aborts the request.
Neither screen repeats the paid test when the reply is lost.
[Provider requests](state/models/providers/requests/provider-api.ts) check replies to reads,
writes and status checks. The [request forms](state/models/providers/requests/provider-command.types.ts)
keep the reviewed revision with the command id. A 401 response needs no
body. A 403 response can name a binding refusal or a missing price.
Any other 403 remains a refusal without a specific cause.
[Display rules](state/models/providers/setup/provider-display.ts)
format server facts without turning unknown results into failures. Each open modal has its own
status region, and closing it returns focus to its own opening control.
The visual fixture checks request bodies with the real verification schema and
rejects a provider id in the body, just as the real route does. All priced-test
specs and captures intercept requests; none uses a paid upstream.

The AI connections panel in Spending reuses the provider command flow for the
organisation key. A model test needs fresh consent. The personal control uses
the [member routes](../server/src/providers/README.robot.md#personal-chatgpt-link).
Account shows just the personal control. Both pages name the current chat payer
and display the [same plan usage](src/app/features/account/README.robot.md). Refresh checks both
idle connections and updates usage. A denied provider read clears the admin screen.

The [Spending page](src/app/features/models/spending/README.md) creates a
[store for one visit](state/models/spending/README.md). The page handles its
connection controls. The store handles the budget, choice lookups and call
reviews. A confirmed change in the budget can coexist with an unresolved call.

`/org/spending` shows global daily and monthly limits, configured paying-group and
assistant limits, reported charges and the amount left. Totals round up to whole
cents for display. An overrun pauses new paid calls. Running calls stay in a
waiting count without reducing the balance. The editor accepts euros and sends whole cents
through `/api/org/models`. Owners and admins can review unresolved calls and
confirm either the actual charge or that the call was never sent. Each command
requires one evidence entry. A lost reply keeps its command reference and offers
a GET status check. The browser never repeats that POST. Each pending command
stays with its permit while another call is open. Access loss clears budgets, effect
references and the open drawer. The browser check captures 1280px and 390px screens and
checks layout at 320px.

A spending POST returning 422 with exactly `status: refused` and
`reason: spending_choice_unavailable` keeps the editor enabled and its typed values.
It shows a fixed correction message beside the editor. The refusal does not refresh
the budget or replace the draft. Other unconfirmed responses keep the existing Unknown state.
A 401 or 403 still clears budget and effect data. The spending component tests
cover correction and access loss; the server Chromium test uses the real HTTP
route and models process for refusal and a corrected save.

The chat shows [approval cards](src/app/features/tools/approvals/README.md)
above the composer. [Approval state](state/tools/approvals/README.md)
matches the saved cards to the viewer's pending choices.
Each visit owns a store. It polls every three seconds and gives a read
fifteen seconds. A missing or malformed decision receipt leaves the choice
locked until a status check. Closing the view invalidates outstanding reads
and prevents a late personal permission receipt from triggering a decision.
Cards with a turn id lose both decision actions when that turn has a
budget stop. A card cancelled by that stop still shows its review and why it cannot
continue. A separately recorded approval outcome stays visible as its own result.
Enter cannot send a decision. Every participant sees the reviewed fields and
consequence. Only the requester sees Approve and Deny. Other participants see
that the requester must decide. Folded cards show only what the server proves.
A used approval says “Done: the tool replied” when `toolReplied` is true.
Otherwise its drawer says “Result not confirmed”. A lost decision reply leads to
one status read. The browser never repeats the POST by itself. A 503 can also
mean the server refused before recording the choice. If a
409 is followed by a still-open approval, the card says the choice was not recorded
and lets the requester choose again. A 200 keeps the card locked with a recorded
message until a later read shows its latest state, even if the first read fails.
Access refusals hide the cards but keep any open or uncertain choice locked. A
15-second timeout ends a stuck poll so later polls can run. The approval drawer
shows the saved result and status check. It closes if that card
disappears. Focus moves to the conversation when a focused card disappears or
access changes, and moves to a folded card when the drawer's opener is gone. No
other person's name, tool-server readback or confirmed result is available from
this contract. The approval API supplies saved times and optional cancellation causes.
The requester-only POST uses the session CSRF token and appends one conditional
decision. A 403 or 400 means the decision was not recorded. A GET while handling
that reply may still record that the approval expired or was cancelled. A 409
means the approval is no longer requested, its conditional append lost, or the
append was rejected. A 503 can mean the server refused before an append or that
the append outcome is not known. Check status sends one GET only.

Transcript tool records come from `agent.command_ran` and `agent.turn_failed`.
Restricted turns do not report commands. Team turns sent from the workspace run
restricted, so they show at most one line explaining a reply failure. Tool details show the
recorded result, UTC time and event reference, then say that the location, account
and attempt history are not available. The transcript does not show raw arguments,
tokens or full tool output. Live tool start and finish rows update one polite status
message. History replay and streamed text do not announce tool changes. If a turn
ends before a tool finish report arrives, the tool says that no finish was confirmed;
it does not claim that the call failed, completed or kept running. Command and tool
lines expand inline and follow the latest saved tool row. Native consent refusals
keep their drawer and refresh their saved details when opened. A stored review
that fails its schema
makes the GET return 400. The browser shows the read-failed state and pauses
decisions.
Chromium captures use intercepted fixtures and do not prove a live governed turn.

Run `nice -n 10 npm run visual:p4-4-screens` to capture direct-chat states at
1280px, 390px and 320px, with normal and reduced motion. The sample checks count
turn and model requests and do not qualify a fresh installation. See the
[direct-chat screen receipt](../../docs/process/p4-4-screens/README.md).

## Desktop view

## Memory reads

[MemoryPanelStore](state/memory/memory-panel.store.ts) starts a visit for each
change of requester, group, assistant or access. A denied visit clears private
state and sends no request, including on initial render. Changing scope cancels
pending reads and discards the draft, its source, the search and review targets.
The component connects native controls and session inputs.
A separate [focus store](state/dialogs/dialog-focus.store.ts) per
dialog remembers the button to refocus. A confirmed removal moves focus
after the rows update. A new visit cancels any pending focus change.

[The shared reader](state/memory/requests/memory-panel-reads.ts) checks each successful
response with the [Protocol validator](../../libs/protocol/memory/reads/src/reads.ts)
for scopes, pages or details. Verify the scope id before accepting a page or
cursor. Require the requested scope and fact ids on readable details, including
after a correction. Reject a conflicting id on a removal notice. Never keep
a label or link from a refused or unavailable source.

[Protocol values](../../libs/protocol/memory/reads/src/read-values.ts)
identify fact and scope kinds and whether the source is still readable.
[ReadOutcome](state/memory/requests/memory-panel-reads.types.ts) describes what
happened to a local request. A checked removal notice means the fact is
missing. A failed request leaves its existence unresolved. Only a checked
reply can supply fact text or a link.

Memory scopes, fact lists and detail reads retry only HTTP 503 with
`{status: "unavailable", reason: "permissions_applying"}`. They show
“Setting up your memory...” during the wait. Reads back off from one second to
five seconds and honour a longer `Retry-After` within a 30-second deadline.
The deadline also cancels a pending request or body read. Closing the panel,
changing scope or losing access cancels the relevant retries. Refusals and other
errors keep their messages without retrying. Writes keep their existing behaviour.

`memory-panel.component.spec.ts` covers recovery, fact and detail waits, the deadline,
cancellation and immediate refusals or outages. After a web build,
`nice -n 10 node scripts/check-memory-scopes-applying.mjs` checks the setup message,
its width and automatic recovery in Chromium at 390 and 1280 pixels. Pictures go
to `/tmp/memory-scopes-applying-captures`. These use browser fixtures and do not
qualify a fresh installation.

The workspace session panel reads `/api/memory/scopes`,
`/api/memory/:scopeId/facts` and the selected fact detail route. It passes the selected
session's group and assistant ids to scope discovery. It keeps results only in component
memory and honours the server's
`Cache-Control: no-store` response by making no browser cache of its own. Search and
scope changes discard old list replies; scope changes and access loss also discard old
detail replies. A refused read clears protected content. Source refusal hides its
reference; source service failure leaves the fact visible and says the source could not
be checked. A denied workspace session also clears every memory value and cancels its
pending reads. A changed requester causes scope discovery to run again. The detail view
uses the shared modal overlay, returns focus to its fact row and shows the scope audience,
kind, revision, saved date and pin state. A rejected search is reported beside the search
field. A stale page cursor is discarded and the first page is read again. A requester
change clears all store form state as well as read state before new scopes load.

[MemoryForgetStore](state/memory/forget/memory-forget.store.ts) retains the reviewed
scope, fact, revision and original command id. Require a matching acceptance
for the next revision with `hidden: true` before removing text. Keep the
focus target in the dialog. Ignore a late response after the dialog leaves
the panel. A completed cleanup cannot revert to pending.

The detail shows Forget only when its current reply has `canForget: true` and the selected
scope is the person's own scope. The review uses `oc-modal-sheet` and contains no fact text.
It sends one `POST /api/memory/:scopeId/facts/:memoryId/forget` with a fresh `mem_` command id
and the current detail revision. An accepted receipt removes the list row and detail text
immediately. It also clears search and stops older list and detail reads. A fresh detail read
that reports a forgotten fact removes its old list row and clears search too. Each selected
fact has its own command and review. A pending outcome for an earlier fact remains available
while another fact is selected. `cleanupStatus` controls the pending, forgotten and unavailable
labels. Pending and unknown outcomes use `GET /api/memory/:scopeId/changes/:commandId`; they
never POST again. Only one status read runs at a time, and a late pending reply cannot replace
a final outcome. Conflict offers one fresh detail read. A 401, 403 or 404 clears protected
state. Late replies after a scope or requester change are ignored. The command remains in browser memory
only. Group and assistant-notes forget and edit, unpin and store Undo have no controls here.
`memory-panel-forget.component.spec.ts` covers the review, one POST, safe outcome and refusals.
`npm run visual:screen-p4-13-forget` captures both widths with intercepted replies;
see [the receipt](../../docs/process/screen-p4-13-forget/receipt.md).

Personal detail shows Edit only with `canCorrect: true`. [MemoryEditStore](state/memory/edit/memory-edit.store.ts)
keeps one target per visit. Confirm only the next revision of the reviewed
fact in the selected scope. The component observes the visible window height
to keep the buttons above the phone keyboard. Only text changes; kind, pin and expiry come from the detail revision.
`storeValidation` checks the 4,096-byte limit and controls. Cancel/Escape send nothing.
Save locks dismissal and sends one `/correct` POST. Its text-free receipt shows accepted
revision, UTC time and old-revision cleanup status. Detail GETs repeat every 250 ms for
at most five seconds, until the detail revision is at least the accepted revision.
The screen shows “Saving...” during this wait. A temporary refusal or older revision
keeps the last detail and controls. If the wait expires, Refresh details starts another
bounded GET-only wait. Edit and Forget stay visible but disabled until the saved revision
is visible, including after a timeout. Forget also checks that wait in its click handler
before taking the detail revision for its request. The server's revision check is unchanged.
`memory-panel-edit.component.spec.ts` presses Forget during that wait and after it at 390 and
1280 pixels. It checks timeout recovery, the submitted revision and the hidden fact.
Both editor revision labels and the saved date come from the same detail snapshot as the next Save command.
A 409 or conflict status keeps the draft and offers one serial Refresh and review GET.
The next save gets a new command id. Lost replies, 503 and unknown offer only serial status
reads with the original id. A 422 returns to editing. Forgotten detail removes old text,
draft, preview and row. Quarantined or destroyed detail clears text from the retained row,
selected fact, editor draft and snapshot. The row shows only an unavailable message. Older
list and detail reads are cancelled so they cannot restore the text. Other unavailable
reasons keep the row and its text, while clearing the editor and saying the text is no
longer available. These rules also apply to the detail read after acceptance. A temporary
detail read failure keeps the last row and controls; conflict recovery keeps its draft
for another read. Refresh requires renewed `canCorrect: true`;
false or absent rights never reopen editing. A receipt for another scope or fact stays unknown.
401/403/404 use the existing access clearing. Scope/requester
changes destroy the editor and ignore late replies. List announcements contain counts only.
`memory-panel-edit.component.spec.ts` covers these guards. `npm run visual:screen-p4-13-edit` uses
intercepted replies; see [the receipt](../../docs/process/screen-p4-13-edit/receipt.md).
Part b remains: receipt cleanup re-check and wording for non-current `contentStatus`.
Fresh-install qualification and real phone keyboard: NOT RUN.

[LiveViewStore](state/computers/live-view/live-view.store.ts) requests
admission when someone opens the dialog. Require both a non-empty ticket
and a session id before loading noVNC. Discard late replies and late viewer
loads if the conversation changes or the dialog closes. Use a new ticket
on each manual retry. Keep the ticket out of error reports.
The [lease channel](state/computers/live-view/README.md) checks each notice
against [Protocol](../../libs/protocol/computers/viewing/README.robot.md)
and passes only binary frames to the current desktop.
Admission uses `POST /api/conversations/:id/view`; the viewer socket uses
`/ws/conversations/:id/view`, through the existing frontend `/ws` proxy.

The session panel and its phone overlay offer **Watch your computer** for a saved
conversation. The `LiveViewComponent` opens a native dialog with
fit/actual-size viewing and Connecting, Viewing, Disconnected and Access changed
states. A participant with chat access can watch a ready computer. A refused
request shows **Unavailable**. Losing chat access closes the connection and clears pixels.
Escape closes the dialog and restores focus to its entry. Changing conversation
or destroying the component cancels admission and closes the old connection.
All viewer buttons have 44px targets. The viewer uses only noVNC's OSI-licensed
core and the authenticated proxy; it provides no control or clipboard path.

`npm run build:live-view-test -w apps/web` builds a separate browser qualification
host from `test/pages/live-view-main.ts`; the k3d test serves it on `/live-view-test`.
[Licence and live evidence](../../docs/process/live-view-evidence.md).

The viewer's **Screenshot** button starts one capture and save request. It shows one
saving message and stays focused while the request runs. The transcript and both viewer
locations use the same capture status component. While Check status reads the feed, its
button stays in place, announces that it is unavailable and ignores extra clicks. If the
read fails, the status gives the same explanation in the viewer or transcript where it
was opened. Try again and the same-request resend move focus to the status region before
the button disappears. A saved PNG appears in the
transcript and Files panel with a name, caption and capture facts. Its preview shows
the image, the computer id, the generation number and a download link. A 503 offers a
same-key retry. An unanswered request shows its command id and says that its result
could not be confirmed. It keeps the Screenshot action unavailable until Check status
successfully reads the feed. That read marks only the unanswered request it began for.
The same-key resend appears after a successful read. A new Screenshot after that read
uses a new command id. A failed read never says that Files were read. A scan rejection
appears once in the transcript and does not show the file name. A 401 or 403 asks the
person to check access; a later denial clears file details and closes the preview.
Thumbnail and preview failures have their own retry states.
The [screenshot screen receipt](../../docs/process/p3-18-screens/README.md) records browser
captures and checks. The [earlier screenshot receipt](../../docs/process/p3-18-screenshots.md)
records the service journey. Sample browser checks do not qualify a fresh installation.

## Team composer and recovery

Private is the safe default. The memory-free choice applies to one turn, uses the
shared disk and has no earlier private context. Both buttons lock while a message
is sending or queued. Retry first reads the pending command's status and reuses its
id if it must send again. Recovery refuses both Send and Retry.
A successful receipt clears the pending command and resets the choice to Private.
The draft stays as typed after refused or lost send replies. Pending commands block
session changes. They are kept only on this page, with their reference shown.

Recovery notices follow the last reply. Changes are announced through the existing
conversation status region. Selection from the notice moves focus to the composer;
recovery restores lost composer focus without taking focus from another control.
A recovered computer shows the lost-request notice only for an affected last turn.
The last confirmed time is calculated from loaded Done turns in the browser.

## Shared assistant administration

An organisation admin opens a group's shared assistant page from People & groups.
The [administration store](state/people/shared-assistants/shared-assistant-admin.store.ts)
reads the group, group list, assistant list and active model list before it
offers a create. It offers the group's model and tool grants, and sends the selected
paying group with the create command. A 401 or a refused read clears the protected
group details. A 403 create refusal keeps the form and its typed values because the
server may have refused a model or tool server that is no longer available.
A lost reply keeps the command and assistant ids. Check status only reads. If no
record is found yet, the page can send the same request again with the same ids.
A confirmed create clears the name and grants before the next create.

`workspace-session.spec.ts` covers these states, partial lost output, default/private posts,
personal posts, Enter, healthy refresh and two sends during one visit.
The visual script captures both the choice and selected memory-free states at three
widths with both motion settings, after finite animations finish. It checks 44px phone
buttons, overlap and overflow. Fresh-install live qualification remains NOT RUN.

## Direct conversations

`/workspace/direct` reads the context, authorised conversation list and colleague
search. Search states distinguish loading, failure and successful empty results.
A newer request cancels the previous search and ignores its late reply. Refresh
uses the typed query. Search returns at most 20 people; the screen asks for a narrower
query. Names already read are kept separately from the current search choices.

The [sending store](state/conversations/direct/sending/sending.store.ts) owns one pending
record for creation, permission checks and
sending. The record keeps the conversation, colleague, original text and stable
create/message references. The composer and chat changes stay locked until a receipt
confirms the message. Only that submitted text clears; a later edit stays in the box.
The screen keeps separate in-memory drafts for each conversation or new recipient.
Reload discards them. No message is called recorded without a 200 receipt.

[Direct chat requests](state/conversations/direct/requests/chat-api.ts) check the HTTP status
before reading a response body. A 401 or 403 means access changed. Other
failures keep the original status. Successful reads use each operation's
Protocol schema. Creation, messaging, closing, archiving, marking a message
as read and changing participants all need a checked `appended` receipt with
a positive sequence. A network error, invalid JSON or a failed schema check
returns `unavailable`. The request helper never retries a command.
While the same send is pending, the sending store can submit the original message
id and text again after HTTP 425. It allows at most six attempts and never
uses that loop for a lost response, malformed receipt or denial.

HTTP 425 `access_applying` means a recorded participant is waiting for the creation
permissions. History and first-page list reads retry 425 and 409 at 100 ms intervals,
with at most 50 attempts and a ten-second request limit. The same history reader handles
creation, catch-up after a saved send and live resync. Cancelling the read also cancels
its next wait. Every socket close cancels the active history fetch or retry immediately.
The socket service sends `connectionClosed` before scheduling a reconnect or reporting
access loss. A replacement connection reads history again before subscribing from the
newly loaded position. Switching conversations clears that pending catch-up.

A history read uses the first page’s end position. Ask for the last row of each page
again because the server checks the current join on every read. Count this row once.
If it has disappeared, discard the earlier pages and live rows and use the newly
visible history, even when empty. A second change of visibility or a failed read of
the replacement clears the conversation. A rebuilt projection can restart the read
from zero once. A page without a new visible row finishes the read.

When a socket delivers messages during a history read, keep those messages and the live
position if the reply covers the starting position but ends before the latest live row.
This applies only to the same projection generation and the same first visible row
when the read started with history. Replace the transcript on a new generation or a
different first row. Handle access refusals before comparing positions.

A successful history read opens the socket from the position it loaded,
so rows applied after that snapshot arrive live. Sends keep their separate waits of
100, 200, 400, 800, 1600 and 1600 ms. A 403 read remains a refusal and clears protected information. A creation
status GET with 403 says that no creation record is available, keeps the message and
offers Try again with the same ids. A message status GET with 404 says no record yet
and offers Send again with the original id and text. Neither status check sends a POST.

History loads before socket subscription. Replies from a former conversation or
access state cannot replace the current view. New rows follow the bottom unless the
person has scrolled up. One live status line announces received messages and recorded
sends. A visible recorded notice stays until the transcript contains that message.
Send errors have their own text; refresh does not change it. Editing clears it.

The Participants button reads `/api/conversations/:id/participants` before showing names
or actions. The creator cannot be removed or leave; only that creator can add or remove
other people, and every other participant can leave. The list uses current conversation
participants, not a group-membership label. A missing colleague name is shown as removed
from the company. Each change posts once with the access position from that read. A lost
reply keeps its command id and offers a GET to the existing change route; it never sends
the command again. Applying, unknown and confirmed results have separate messages. A
refused participants read clears messages, names, drafts, participants and pending sends
and focuses the unavailable heading. Replies from an older conversation or an earlier
access period cannot restore that content.

The [screen checks](../../docs/process/p4-4-screens/README.robot.md) record API details,
captures, intentional design differences, guard removals and remaining live checks.
The [recipient checks](../../docs/process/p4-4-start-evidence.md) cover the first draft PR.

Dialog methods installed by model-registry, invite-panel and member-role tests
remain writable, as browser methods are. Other component tests can replace methods
on their own dialog elements or the shared prototype even when the Angular runner
reuses a test environment. The people specs check that both `showModal` and `close`
can be replaced and restored. The model-registry spec checks replacement on an element.

## Memory store and receipts

[MemorySaveStore](state/memory/save/memory-save.store.ts) posts facts to
`/api/memory/:scopeId/facts`. It checks both the write and the status reply with
[the save validator](../../libs/protocol/memory/receipts/src/receipts.ts).
A receipt for another scope leaves the command unconfirmed.
Save, Edit and Forget use the [same outcomes](../../libs/protocol/memory/receipts/src/receipt-values.ts)
as the validators. An accepted removal hides the fact before cleanup finishes.
[Save and Edit](state/memory/memory-panel-store-input.ts) check drafts with
the [save command's text validator](../../libs/protocol/memory/save/src/save.ts).
The byte count drives the counter and distinguishes a length error from an
unsupported character. The [draft tests](state/memory/save/memory-input.spec.ts)
check that length takes priority over character errors and both precede
audience checks. Only personal Memory accepts preferences.
Trusted source references come only from an authorised fact
detail read; the server checks them again. A saved receipt follows an accepted event.
`memory_busy` waits for `Retry-After` before offering the same command again. If the
reply may have been lost, Check status only reads
`/api/memory/:scopeId/changes/:commandId`; it never sends the fact again. Drafts and
command references stay in page memory. An unknown result keeps its command id and
status check when Cancel is pressed. A 401, 403 or refused 404 clears the draft, source,
receipt and pending command before the response body is read. A requester or scope change
also clears them, and late replies or delayed retries from the old request are ignored.
Invalid text shows the matching byte or character explanation beside the field and sets
`aria-invalid`. Cancel while editing makes no request. Undo and Edit actions remain
unavailable.

`memory-panel.component.spec.ts` covers cancellation, UTF-8 byte limits, scope-limited
preferences, saved and failed receipts, busy retries and status checks that never
resend, access refusal, pending requester changes and validation feedback. Browser
captures show the detail and invalid form at desktop and phone widths:
[detail](../../docs/process/p4-12-memory/captures/MEM-03-1280.png),
[phone form](../../docs/process/p4-12-memory/captures/MEM-30-390.png),
[validation](../../docs/process/p4-12-memory/captures/MEM-31-1280.png),
[saved receipt](../../docs/process/p4-12-memory/captures/MEM-32-1280.png), and
[unknown receipt](../../docs/process/p4-12-memory/captures/MEM-30-1280-unknown.png).

The [group recipient captures](../../docs/process/p4-5-pr5/receipt.md) show this picker
at desktop and phone sizes with fixture replies.
The [participant screen checks](../../docs/process/p4-5-pr7/receipt.md) show the
participant and unavailable states at desktop and phone sizes with fixture replies.
Participant events update the open list and the conversation's participant names as
they arrive. After a socket resync, the screen reads the current conversation list and
replaces the open participant rows with the server's current list. A participant event
cancels an older participant read so its reply cannot undo the live change. The add search
uses the server's matching-colleague results and follows its next-page cursor. An uncertain
participant command stays with its conversation, so another chat cannot replace it. Links
to another workspace page also stay on the screen until the command status can be checked.
The phone picker is a modal dialog with trapped keyboard focus; Back returns focus to its
opener. Access loss clears the shared socket message cache along with the page's drafts,
names, participant rows and transcript. The socket service ignores handlers left over from
the closed connection.

## Model access editor

The [editor](src/app/features/models/providers/access/model-access-editor.component.ts)
uses one [store](state/models/providers/access/model-access.store.ts) per instance.
Opening Access on the model table opens a drawer. Provider setup keeps one
editor per selected model while the person changes steps. Each editor uses the
[model grant API](../../docs/api/providers.md#changing-model-grants) and validates replies
with the shared protocol schemas. Each request selects its response validator
before reading JSON. A write can return refusal details instead of a complete
receipt. Only a receipt for the same command, model and operation starts
the confirmation check. One selected row produces one command. Only a proved
pre-append failure offers Try again, with identical bytes. Uncertain outcomes retain
that command in memory across drawer closes and offer GET-only status checks.
Before each drawer POST, sessionStorage keeps one strict record per model with only modelId,
commandId and operation (grant or revoke). Opening Access after reload reads this
reference without a request body, reads access and checks the original command.
Unknown replies, including 404 and 503, cannot offer another save. Bad entries are
dropped. Blocked storage does not interrupt the editor. Saved, conflict, no_effect
and proved unavailable replies remove the record. Access loss clears every model record.
Each check makes at most three status reads. Saved waits for content and IAM to be
current and for a fresh grant list. Access refusal clears details and ignores late replies.
Either parent provider or registry GET returning 401/403 clears the page and drawer
immediately, without waiting for the other GET. Both parent and drawer reads are aborted.
The browser checks hold the other parent GET and a candidate GET pending, then release
successful replies after refusal to prove that names and controls cannot return.
Run `npm run visual:screen-p4-22-access -- --check` to check without rewriting captures.
The picker reads 50 candidates of one kind at a time. Load more uses next as after,
keeps existing rows on failure and removes duplicate ids. Switching kind resets paging.
Names never enter storage or addresses.
Configured uses and grant paging are absent from the API, so no Missing rows are inferred.
`npm run visual:screen-p4-22-access` uses intercepted HTTP replies and the web build.

Provider setup keeps one inline editor per selected model. Each editor reports its
model, command, operation, grantee and phase to `ProviderSetupAccess`. The
[setup store](state/models/providers/access/setup/provider-setup-access.store.ts) keeps
the latest result per model, recipient kind and recipient id in memory only. Chosen assistants stay Missing until Saved. Done
shows provider facts and confirmed grants; the enabled count waits for a current
models_selected receipt at the same provider revision and counts the server's
`enabledModels`, never the draft. A newer provider revision hides the count's tick.
Back to Access keeps the original pending commands. Saved models cannot be unticked;
setup does not offer reviewed removal or rely on a failed or unsupported use inventory.
A model with an applying or unknown grant cannot be unticked either. These grants
block closing setup, including Escape and the footer buttons, until status resolves.
Access loss still clears protected content immediately.
The step markers show navigation, not successful saves. No overall completion is claimed.
`npm run visual:screen-p4-22-setup-access` uses intercepted replies.
The [setup receipt](../../docs/process/screen-p4-22-setup-access/receipt.md) records its limits.

## Models table

The table joins active registry ids and task routes with enabled OpenAI connections.
It reads one access list per enabled model, bindings only for connections that enable
one, and shared names from `/api/assistants`. A current, complete grant list permits a
missing assistant-grant warning. An applying list says Still updating. The bindings
reply counts personal assistants as well as shared ones. When that count differs from the
assistants the page can check, it says Assistant access not checked. Failed reads keep
the same unchecked status.
The table clears on any 401 or 403 and ignores pending replies. A failed parent refresh
keeps dated rows and locks provider actions. Closing Access rereads that model's list.
`npm run visual:screen-p4-22-tables` captures the table states at both widths.
The [receipt](../../docs/process/screen-p4-22-tables/receipt.md) records visual limits.

The existing screen receipt records its limits.
Adding `-- --part2` writes only the new paging and reload captures.
The [original screen receipt](../../docs/process/screen-p4-22-access/receipt.md) and
[reload and paging receipt](../../docs/process/screen-p4-22-access2/receipt.md) record the limits.

## Initial tool publication

The tools page stages initial modes in memory and reuses the detail page for step 5.
After a review is saved, mode Save controls and exact review stay available
until publication.
The fresh policy must match the staged sequence, catalogue, connection and saved account mode.
At review, `account-review.component.*` offers Needs no key or Needs a personal key. The latter
requires an explicitly chosen read-only identity tool.
The [review command](state/tools/publication/review-command.ts) includes
that choice in the saved review. The publication confirmation names the chosen mode.
Definitions and declarations are escaped text. Allow and Ask require declared zero cost
and approval details. The audience GET must return a complete, current list before
confirmation. Publishing changes no grants, accounts or approvals.
Only the original review or publication id enters sessionStorage. Reload checks that original command.
A Ready reply needs complete acknowledgement fields and the current publication binding.
Each status check has a request number. Policy reads, status reads and failed reads from
older checks cannot change the latest result. A policy reply below the sequence already
shown is rejected. Access refusals still clear protected data from any outstanding read.
Applying and Ready show a compact status card. Unknown keeps its original reference and
Check status near the top. Conflict offers a fresh review or Discard my edits. Refusal
clears details and links to Overview. Phone confirmation actions sit at the bottom.
The exact evidence tests cover the receipt's server, change, review and generation,
both source sequence bounds, expiry, date order and all five staged review bindings.
Removing each of those 13 guards separately makes its matching test fail.
The integration facts route is absent on this base; the page says it is unavailable.
Expanded published-mode and apply details await their frames. No backend policy changed.
`npm run visual:screen-tools-publish` uses intercepted APIs and no live stack.
The [screen receipt](../../docs/process/screen-tools-publish/receipt.md) records its limits.
Direct chats subscribe once per socket. Reloading history after sending a message does
not resubscribe on that socket. A replacement socket subscribes from the latest position.
A 1013 busy close shows Reconnecting and keeps saved messages. Focused tests cover
cancellation on closes 1000, 1006 and 1013, saved rows after reconnect, a replaced history
read, cancellation during a fetch and the real ten-second limit on a stalled fetch.
HTTP 503 remains unavailable;
403, explicit refusals and policy closes still clear protected data.

## Initial tool audience

The unpublished tools page reads `/access` and 50 member or assistant candidates per page.
One selected row sends one `/access/changes` command. Review access waits for the original
receipt's content and IAM confirmation and a fresh access read. Conflict and no-effect
require Refresh audience. Unknown checks only the original id, including after reload.
An audience read outage holds Review access; only an unresolved grant also holds tool mode saves.
Only the id and grant/revoke action enter sessionStorage; names stay in memory.
Any 401/403 clears the parent and editor, including replies from an older candidate read.
INT-31 uses existing chip styles and shared states. The explanation requires explicit
person and assistant choices. `/api/members/:memberId/access` supplies assistants from
the selected server row. It uses the same member inventory as the explanation route.
Grant order never supplies the relationship. The link stays hidden while the read
is pending, when it fails, or when no assistant can be checked. The server rule is unchanged.
After publication each saved grant can take effect immediately. The same screen
supports one member or assistant at a time. Group and bulk changes remain outside it.
`npm run visual:screen-tools-access` captures intercepted replies at both widths.

## Upload readiness

[The drop target](src/app/features/files/file-drop.directive.ts) accepts desktop file drops over the transcript and composer.
The [drop store](state/files/file-drop.store.ts) counts nested targets and clears the
highlight on blur or resize. Text and link drops do nothing. Document handlers prevent file drops elsewhere from
opening a browser page. Layouts up to 700 px keep Attach without a drop state.
Disabled, queued and shared-assistant sessions do not accept drops.
Direct and group chats have no Attach button, drop label or drop highlight.
The composer uses the existing accent colours, a dashed outline and the polite
label “Drop files to add them”. The Attach path remains available to keyboards.
`UploadBatchStore` sends files in order through the existing `ChatSessionStore.upload` flow.
A failed file keeps its request key for Retry upload while later files continue.
Leaving the session discards files held for retry.
The composer shows an upload chip for each selected file. Typing stays available.
When HTTP 201 includes `scanWarning: 'outdated'`, the chip asks the member to contact
an admin about virus protection. The warning stays with the file through delivery
and switching chats. It has no effect on Send or Retry. After a reload, the transcript
and Files use the warning saved in `file.uploaded`. They match the full file path,
including its id, so files with the same name can have different warnings.
HTTP 422 still refuses malware. HTTP 503 still reports an unavailable upload.
Send and Enter wait for the upload and workspace delivery; a refused chip does not
hold other files. `UploadBatchStore` derives chip readiness and sendable file ids from
`file.delivered`, in either order relative to the HTTP acknowledgement. Before delivery,
the chip and Send both say Preparing files…. The saved message command keeps the
ready file ids with its text.
An uncertain message reply checks the same command id before resending. A confirmed
send removes every chip and the earlier upload status line no longer appears.
Retry and Remove reuse `elements/controls.css` for a minimum 44 × 44 pixel touch target at
both widths. Remove also cancels the active upload. `npm run visual:chat` measures
both controls, including cancellation, and checks named-file status, Retry and Send
with multiple chips against an intercepted API.
Composer and sent states were captured at 1280 and 390 px with intercepted
replies in `docs/process/chat-attachments/`. The file-sharing journey records fresh-install checks separately from these intercepted captures.
[The drop tests](src/app/features/files/file-drop.directive.spec.ts) check workspace drag events at the upload request boundary.
The batch cases use Angular signals and run in `state/files/uploads/upload-batch.store.spec.ts` with the
other Angular tests.
[The composer tests](src/app/features/conversations/elements/chat-composer.component.spec.ts)
check that chats without Attach have no drop controls.
Each workspace suite uses the [same browser setup](test/support/conversations/workspace/workspace-capture.ts)
to install the missing dialog methods and restore them after every test. Access-loss checks open the preview before clearing it.
`npm run visual:chat-drag-drop` builds the app and captures intercepted API screens.
Images are in `docs/process/chat-drag-drop/`.

After HTTP 201 for a file or screenshot, [check the receipt](../../libs/protocol/record/receipts/src/append-receipt.ts)
for `appended`, a positive sequence, a valid file id and any scan warning.
A damaged receipt leaves the upload available to retry or the screenshot
waiting for a file check. HTTP 422 still reports a rejected screenshot,
even when the body is unreadable.

`state/files/uploads/upload.ts` keeps the upload promise pending after HTTP 201 until the file-list
GET succeeds. It reuses `fetchConversationRead`: HTTP 425 or 409 retries every
100 ms for at most 50 attempts, within a ten-second request limit. Other failures
return immediately. The upload's abort function cancels both the POST and these
reads. `UploadBatchStore` then keeps the chip preparing until workspace delivery.
The tests in `state/files/uploads/upload.spec.ts` hold the file-list reply to check that accepting
the POST alone does not mark the upload ready.

## Website behaviour details retained during the guide update

## apps/web

## What this is

The website people use to chat with their assistant and manage an OpenCrane organisation. It runs in a browser and sends requests to `apps/server`, the back end. Passwords go to the sign-in service, not to the website.

## Where it fits

This is the browser app layer. It talks to `apps/server` over web requests and a live connection. The shared message rules in `libs/protocol` check data before the website shows it.

```mermaid
flowchart LR
  server -.->|recovery tests use the transcript helper| web
  web["apps/web<br/>sign-in, chat, dated approvals cleared on closure, native refusals, saved read and archive choices, access clearing, welcome survey and admin pages"] -->|requests, spending corrections, status reads, one subscription per connection, upload list checks, catch-up after reconnects and access closures| server["apps/server<br/>the back end"]
  web -.->|uses| protocol["libs/protocol<br/>message rules"]
  web -->|keeps the viewer open when only the group name is private, shows capture results| capture["Reply and screenshot status<br/>workspace and viewer"]
  web -->|saves keys and grants; reads model use and facts| providers["Provider pages<br/>keys, checks, model choices, chat switch-on, access and receipts"]
  web -->|chooses audiences, checks person and assistant pairs, reviews tools and keeps results| integrations["Integrations pages<br/>register, add, package admission, changes, tools and access explanations"]
  web -->|checks role and removal outcomes; clears on lost access| people["People pages<br/>member directory, group changes, owners and invitations"]
  web -->|reads, stores, corrects and forgets| memory["Memory panel<br/>scopes, personal facts, sources and checked changes"]
```

## What it is responsible for

Uploads stay pending while the server prepares their saved file list. The page
checks again briefly before showing Ready. Leaving the page cancels those checks.

The Spending editor keeps the typed ceiling and payer when a chosen group or shared
assistant is unavailable. A message beside the editor asks for another choice.
Losing Owner or Admin access clears spending details and closes the editor.

Each table owns one [store](state/models/providers/table/model-table.store.ts).
A changed registry or provider list replaces all outstanding checks.
A 401 or 403 clears the table and stops the other reads before notifying
the provider page. Closing the editor rechecks only the last model it opened.

Admins can grant or remove model access for one person, group or assistant at a time.
The editor checks that each save has taken effect. An uncertain reply offers a status
check with the original request id, including after a page reload. The candidate list
loads more people, groups or assistants when requested.
Provider setup uses the same editor for each selected model. Its last step lists
confirmed saves separately from changes still being checked. Saved models stay selected
until removal can check their existing uses. Pending access changes keep setup open
so the original request can still be checked.

The Models table shows models enabled on a connection, their task routes and granted
audiences. It names a shared assistant whose selected model lacks its own grant.
While grants are updating, or when some assistants cannot be checked, it leaves the
assistant check open rather than guessing an answer.

- Shows a single sign-on card with a clear email sign-in notice, a cancellable
  handoff, and a plain failure message. It also shows the first-owner claim page.
- Lets a person enter their name, optional pronouns and work description for the
  welcome survey. It shows their current groups without offering to change membership.
  It shows saved progress, checks an uncertain save, and asks before changing
  an answer recovered after a failed read. Changing saved work asks before clearing
  later answers or replacing saved groups. Lost access clears the answers, even when
  a group read finishes after the person leaves that step.
- Lets a person choose their assistant's tone, answer length, citations and desired
  tasks. These wishes give no access to groups or tools. A completed survey links to
  the Assistant page, which shows when persona review becomes available.
- Lets people start conversations, send messages and stop a reply.
  A stopped reply keeps its partial text and shows only its stopped outcome,
  both live and after a reload. A model error shows “Reply incomplete”.
  Other failures show “Reply failed” unless the member lost model access.
  Closing a session clears its approval cards and any open approval details.
  An approval awaiting another use still shows its earlier saved uses.
- Shows why a spending limit stopped work, including its reset time when available.
  A stopped approval, including one now cancelled, keeps its review visible without decisions.
- Lets Owners and Admins create an email invitation and copy its link. If the reply is
  lost, the People page checks that request's status before showing a link.
- Lets organisation admins create shared assistants for groups and members start private
  sessions with them.
- Lets someone choose one colleague for a direct conversation between two people.
  Direct chats send human text and never start assistant work.
- Lets someone choose several colleagues for a group chat, or review the current members
  of one of their groups. Human chats never start assistant work.
- Shows group conversations with each message's saved author and resumes live updates
  from the last message shown. Each draft stays with its conversation. A saved message
  means the server recorded it; it does not say that anyone received it.
  A closed live connection cancels an outstanding message read. Reconnecting reads
  the saved messages again before resuming live updates.
  If saved messages are still being applied, the page briefly retries the read so they
  appear without a manual refresh.
- Saves how far someone has read in a direct or group chat after the newest message appears.
  Losing access clears its messages, draft, names and files, even when an older reply arrives later.
  A closed live connection that reports lost access clears an open chat as well. The lock notice
  receives keyboard focus, and phone headers show every chat action without clipping.
- Lets a group creator add or remove participants and lets other people leave. It locks
  the creator in place, marks a colleague who left the company as removed, and checks an
  uncertain change by reading its original status. Losing access clears the conversation.
  Phones show the participant list with a Back button; the view honours reduced motion.
- Shows every selected recipient in a full-screen review. Groups larger than three need
  that review before the first message can be sent. Message recovery stays on screen while
  the first send is unresolved.
- Shows live tool updates, reviewed approvals and sanitised tool details. It also
  shows uploaded files and the assistant's desktop. An incomplete review names its
  missing fields. The requester can deny it, while other participants can only read it.
  A decision checks the latest card again before it is sent. Finished approvals
  show their saved times and the recorded reason when one exists. A used approval
  keeps its result check inside its details.
  A refused native consent request shows its saved request reference and, when known,
  the server name. An older detail reply cannot change a reopened drawer. It grants no
  tool permission.
- Keeps the conversation list available when a saved chat link is missing and says
  that the selected chat cannot be opened.
- Shows Recent and Archived conversations at `/workspace/conversations`. People can
  search titles, load more results and open an older chat from its saved link. If the
  list changes during that search, the website starts it again once.
- Reads the server's separate completed welcome row in those lists. The saved welcome
  opens `/welcome`, including from Archived. Its archive control checks the saved
  welcome id and archive position. A lost reply checks the original command id.
- Lets people archive or unarchive a direct or group chat from its header. The server
  saves the choice for their own list. An archived chat stays readable and can still
  receive messages. An uncertain save keeps the person in that chat until they check
  its status. Group chat headers show the full saved title.
- Gives admins pages for People & groups at `/org/people`,
  `/org/people/groups/<id>` and `/org/people/owners`, an integration register and detail at
  `/org/integrations` and `/org/integrations/<id>`, adding a remote server, and setting
  modes for each tool, as well as models, spending and change history.
- Shows when changed tools pause an integration. The changes page compares the saved
  field types and limits, titles and other details. Admins can open each full definition.
  A failed policy read is visible;
  earlier rows keep their last successful check time. Admins can review the current
  tool list when the saved comparison is complete, then save its publication. Calls stay
  paused while publication is applying. A lost reply can be checked by its original
  reference after reopening the page. A later tool change can be reviewed after an older
  publication, including when its reference was saved in the browser. An uncertain
  publication for the current tool list still needs a status check. Publishing cannot
  restore old approvals.
- Accepts an exact package image digest and shows dated admission checks. Continue
  stays disabled while tool discovery is unavailable. The form checks encoded host
  names before sending a package. It shows when a signature or licence is refused,
  and when a scanner has no result. A failed read can be checked again. Saving gives
  nobody access. After a refusal, choosing another version moves keyboard focus to the
  new image field. An older status reply cannot clear a newer package.
- Lists current members with search and more pages. A refused member read clears both
  member and group details. A temporary read failure keeps loaded rows visible.
- Lets Owners and Admins add an active organisation member to a local group from its page.
  It waits for the add request before offering a status check or the same request again.
  It checks that the group and access records are current before showing the addition as done.
- Shows each member's recorded groups and grants in a table that becomes labelled cards
  on phones. A missing member or lost access clears the page. A failed refresh keeps
  earlier details with separate times for member and grant data.
- Lets Owners and Admins change a Member or Admin role. It checks the saved change
  before showing the new role. An uncertain result keeps the original status check
  and pauses removal. A pending removal pauses role changes.
  A person with a read-only view sees only the member's name and role.
- Lets Owners and Admins review a member's departure before removal. The review names
  ending organisation and group membership, lost tools, a recorded personal computer,
  work needing a separate decision and saved history. A confirmed removal replaces the
  old member detail with its outcome. An uncertain removal stays tied to its original
  request and can be checked without sending it again.
- Lets organisation admins create a shared assistant for a group with selected grants
  and a fixed paying group, including groups managed by an identity provider. Group
  membership does not grant desktop access.
- Clears private information when the server refuses access.
- Explains a named tool's person grant, assistant grant and account state. A failed check
  stays unknown, and a refused read clears the explanation.
- Lets a signed-in person open Memory in the workspace session panel to read permitted
  scopes, search facts, inspect source status and store a fact with a checked receipt.
- Adapts the workspace and menus for phones and desktop screens.
- Supports keyboard use in menus, dialogs and the chat workspace.
- Show organisation tasks on Overview. Routines remains unavailable.
- Not built yet: several personal settings pages, which show an unavailable message.

Admins can stage modes for newly added tools, review their declared costs and approval
details, then choose named people and assistants one at a time. Each save waits for
its recorded result and permission updates. Both need access. Draft grants give no
access before publication. Admins then confirm the saved catalogue and audience.
For an access explanation, an admin chooses a person, then an assistant listed for
that person by the server. The link appears after both choices are checked.
Publishing creates no grants.
Calls wait until the gateway acknowledges the publication. Reload keeps its status check.
Publishing and its result use a short status card. An uncertain result keeps Check status
near the top. Overlapping checks keep the latest result and the newer saved tool policy.

## Processes it handles

Direct chats reconnect after a busy server closes their connection. Refreshing
a saved message keeps the current subscription instead of opening it twice.

1. **A person signs in.** The website checks whether they already have a session.
   Otherwise, it sends them to the sign-in service after a short cancellable wait.
   A failed sign-in shows a safe message and offers another try. After sign-in,
   they return to the start page and can open the workspace.
2. **The first owner claims a new installation.** They sign in and enter its one-time token. The server records them as the owner.
3. **A person sends a message.** The website opens a conversation and sends the message to the server. It shows the reply as it arrives and offers Stop.
   After Stop, it says “Stopping…” while it waits for an ending report. If no report
   arrives, it says “Stop not confirmed” and keeps the reply active so Stop can be tried again.
   A failed reply keeps its failure explanation even when Stop was requested.
   Team turns are private by default. A memory-free choice applies to one turn and
   explains that it uses the shared disk. Recovery pauses sending and explains why.
   A reply whose output was lost stays incomplete. Approval cards show the reviewed
   change to every participant, while only the requester can approve or deny it.
4. **Colleagues start a human chat.** One person searches joined colleagues and chooses
   one for a direct chat, or adds several people for a group. They can also review the
   current members of one of their groups. The server creates the conversation only when
   they send the first message. If group membership changes after review, they review it
   again. Each draft stays with its conversation. Group transcripts show the saved author
   on each message and continue from the last message shown. A saved message means the
   server recorded it; it does not claim that anyone received it. The server records human
   messages and starts no assistant, computer, memory or model work. Group participants can
   be reviewed in the conversation, and their list updates as people join or leave. Only its
   creator manages other people; the creator stays in the chat and everyone else can leave.
   Colleague search includes later result pages. A lost reply keeps its original change id,
   and workspace links stay on the page until that change's status can be checked. When the
   live connection needs to catch up, the website reloads the current participants from the
   server. Once the newest message appears in a visible tab, the website saves the read place
   for that direct or group chat.
   Access loss clears protected chat details and late replies.
5. **An admin adds a tool server.** MCP (Model Context Protocol) lets an assistant use tools from another server. The admin searches the public Registry or supplies an HTTPS address. The website shows the discovery result. When tools are ready, the admin can continue to set each tool to Allow automatically, Ask or Block. If a save reply is lost, the website checks the saved modes before offering another action. It never sends the save again.
6. **An admin checks an integration.** The website shows registered MCP servers and the facts it can read for each one. An admin reviews changed tools, saves publication and checks its progress before calls resume. Refresh keeps the current page and keyboard focus in place while it reads again. A tool access explanation shows the two grants and account check from a dated server reply. It does not say that a call can run.
7. **A person watches a computer.** The website opens a read-only live view. A screenshot can be saved to the conversation. The transcript and Files panel show its name and capture facts. The preview shows the image and offers a download. Failed saves, scan refusals and access changes have separate messages. If the reply is lost, the website checks Files before it offers another action. The same status appears in the viewer and chat, and keeps keyboard focus while Files are checked.
8. **An admin checks a change.** The website shows organisation history to people with access.
   Child publication entries show only the chat ids returned by the server's current
   access checks. A parent chat link never opens the child or its files. The shared
   audit schema rejects extra private fields before the view renders them.
9. **An Owner or Admin opens People & groups.** The website checks group reads,
   shows members and grants, creates groups, adds a member to a local group and removes
   a member after review.
   An organisation admin can also create a shared assistant for a group, even when an
   identity provider manages the group's members. The assistant keeps one paying group
   for its private member sessions.
10. **An admin reviews spending.** The website counts only reported charges. An Owner or Admin can inspect an unresolved call, record a receipt or verify that the call was never sent.
11. **An admin connects a model provider.** The website records the connection name and saves
    a key without showing it again. A lost reply keeps the original reference and offers a
    status check before another save. A paid model test needs consent for one request. An
    unknown outcome stays locked while the website checks its status.
12. **A member starts a private shared session.** The website shows assistants they can use, confirms the fixed paying group, then opens their private conversation. Group membership does not give desktop access.
13. **An Owner transfers ownership.** The website reviews the proposed successor and asks the server to record the transfer. It shows success only after the server confirms it. A lost reply keeps its command reference and offers a read-only status check.
14. **A person reads memory.** The workspace session panel lists permitted scopes and facts,
    searches and pages through them, and checks each source separately. Scope changes and
    access loss discard old replies. A refused write clears the draft and its command too.
    Changing requester clears the form and ignores replies from the old requester. An
    unknown write keeps its original command available for a read-only status check.
    Memory is not saved in browser storage. People can edit the text of their own facts.
    A changed fact needs review before another save. An uncertain correction offers a
    status check for the original request. Losing access clears the draft. After a correction,
    Edit waits for the latest detail. The editor shows the revision that its next Save sends.
    If the server quarantines or destroys a fact’s text, the page clears it from the list,
    detail and editor. Its row says the text is unavailable without claiming it was forgotten.
15. **A person forgets one of their facts.** The Memory panel asks them to review the effect
    before sending one request. The fact disappears when the server confirms it is hidden.
    The panel shows whether cleanup is pending, complete or unavailable. An uncertain reply
    offers a status check for the same request. A second fact gets its own review while the
    first fact's pending outcome stays on the page.

## How to run or test it

Server display and recovery tests use [conversation replay](test/conversations/replay-conversation.ts)
to check the complete transcript and the latest visible turn after a stop.
Only test code calls this helper. The browser builds the transcript from validated rows.

```sh
npm run dev -w apps/web
npm run build -w apps/web
npm run typecheck -w apps/web
```

Builds reuse compiled files locally and in CI. Browser fixture checks prepare a
development build before starting their test servers.

The desktop viewer first asks for access, then connects its socket and display.
`src/app/features/computers/live-view/viewer/novnc-constructor.ts` selects the noVNC constructor from the development or production
CommonJS import shape. Its type declaration describes both shapes. The production
browser regression builds `test/pages/live-view-main.ts` and checks decoded RFB pixels at
1280 and 390 pixels through the shared website proxy. The viewer clears the picture
when permission expires or the session closes.

## Where to read more

- [README.robot.md](README.robot.md): routes, message details, limits and test commands.
- [apps/server](../server/README.md) handles the website's requests.
- [Who may watch a computer's live desktop, and why](../../docs/adr/0006-computer-disk-and-live-view.md).
- [The shared words used in these guides](../../GLOSSARY.md).
- [Screenshot screens and browser checks](../../docs/process/p3-18-screens/README.md).
- [Ownership screen binding and receipt](../../docs/process/p4-2-screens/README.md).

## Takeover cancellation wording

Approval cards map `cancelReason: takeover` to “Cancelled: desktop takeover” with
the existing dash glyph and saved end time. The approval component tests include
this cause. This adds no desktop control screen or action.

## Personal key notices

`chatContextSchema.personalConnections` advertises the personal connection routes.
[The chat notice](src/app/features/tools/personal/notice/personal-connection-notice.component.ts)
asks the [notice store](state/tools/personal/personal-connection-notice.store.ts) to read the current requester's missing connections for
their personal assistant. Each notice links directly to My tools with the server id
and a validated conversation id. A draft, attachment or queued message keeps chat open in
its original tab. Only identifiers travel in the link.
The read uses the same server, access and verified selection readers as tool offers.
A failed notice read clears notices but does not disturb conversation access or history.
Window focus refreshes the read after a member returns from My tools.

## Tool reply wording

Approval details and status announcements use “Done: the tool replied” only when
`toolReplied` is true. Unknown and transport-only results keep “Result not confirmed”.
The drawer retains the saved use times and cannot reuse a consumed approval.
`npm run visual:stage-b-polish` checks both drawer states and complete waiting-card
captures at 1280 and 390 pixels against the built app with ordinary browser fixtures.

## Assistant files

The [preview store](state/files/preview/file-preview.store.ts) counts bytes as it reads.
It cancels the stream above 20 MiB even without a length header. A retry or
close cancels the old read and discards text, the read time and the local URL.
The [dialog](src/app/features/files/preview/file-preview.component.ts) only
embeds a PDF from a local blob URL. It never renders HTML. A 401 or 403
offers an access check. A missing file has no retry action.

Uploaded file records with a `turnId` supply file details without making a second card.
The corresponding `agent.file_changed` event puts the card in the assistant's reply.
Refusals reuse the upload reason wording. PNG, JPEG, GIF, WebP and SVG cards load
thumbnails through the existing conversation file route. The preview fetches SVG
through that route and renders it only as an image. Reply links beginning with
`/workspace/artifacts/` or `file:///workspace/artifacts/` resolve by file name
against published files this viewer may open. Published PNG, JPEG, WebP and GIF
image syntax loads inline through the same checked conversation file route as cards.
Other published image syntax opens a file preview link. An unmatched or ambiguous
name shows its file name and says the agent has not shared it. Other local file
paths show the same note without exposing the path. Assistant replies in the workspace
offer Share beside this note. It sends a visible request for a fresh copy through the
normal message route. Only the server's scanned publication creates a file card.
The action waits while the composer has a draft or attachments, another turn is active,
a send needs checking, the session is closed or access is unavailable. A refused send
keeps the request in the composer for its normal Retry. Member messages, colleague
chats and temporary private replies do not offer this assistant action. Remote image syntax stays text;
ordinary HTTPS and email links still work.
`npm run visual:assistant-files-2` captures both widths with an intercepted API.
`npm run visual:reply-images` captures inline images and
unshared paths at 1280 and 390 px with an intercepted API.
Fresh-install qualification remains NOT RUN.

## Volatile personal reply state

[Private reply state](state/conversations/personal/private-reply.store.ts) holds one private reply for
an owned personal session. `WebSocketStore.privateReceived` checks frames through
`serverMessageSchema` and bypasses both the 20-frame cache and ordinary `received`.
The first live server frame supplies thread, computer generation and input generation;
HTTP history deliberately omits those fields. Later clearance must match all of them.
Projection generation is checked separately and never compared with computer generation.
Only a new turn start received after socket readiness accepts a reply. HTTP history and
reconnect catch-up cannot enable an old turn. Completion retains an existing reply but
refuses first delivery after completion. Output-loss metadata does not clear live text.
Stop, failure, closure, access loss, projection replacement, socket loss/replacement,
navigation and destruction discard it. HTTP completions cannot restore it.
`oc-sign-out` shares one native `POST /auth/logout` form with `text/plain` encoding
between the sign-in screen, workspace rail footer and phone menu. It calls
[`BrowserSessionStore.signOut()`](state/identity/browser-session.store.ts) before navigation, which broadcasts sign-out.
`ChatSessionStore` keeps the optional role from `chatContextSchema` in a signal and
clears it on access refusal. Settings links use `isOwnerOrAdmin`, shared with
organisation navigation; a missing role hides them. Server access checks still
decide whether a person may open organisation settings.
Other tabs disconnect and clear protected content immediately. Focus, pageshow and a
return to visible state check `/auth/me` with `cache: no-store`. New private replies
are blocked during that read; clearance still discards existing text immediately. A refused, signed-out, failed or timed-out read ends delivery;
a late successful read cannot undo a sign-out. The read has a five-second timeout.
`test/conversations/private-reply-browser.test.ts` runs two real Chromium pages with intercepted HTTP and
WebSocket replies, including a missed broadcast. It checks the rendered reply and
connection state in a development build. Uploads
reuse a connected socket so they do not discard an unrelated reply.

The workspace renders this signal separately from saved rows, using `AssistantMarkdownComponent`.
Clearance removes its DOM, citation labels and generic status. A cleared or lost personal
reply shows “Reply unavailable”; output-loss metadata never hides a valid live reply.
A turn start received during subscription catch-up cannot enable delivery.
Private Mermaid diagrams use a separate sandboxed document per drawing. Abort removes
that document, cancels startup and response listeners, and ignores late drawing results.
Pending clipboard copies and diagram imports stop holding the reply when it is removed.
The browser may finish a copy it already accepted, but its result cannot restore cleared text
or copy feedback. `check-private-reply-retention.mjs` holds copies in Chromium and checks
that WeakRef references to components, detached elements and images no longer resolve
after clearance and forced garbage collection. It also holds diagram startup and copies
the source while drawing waits. It waits for both copy handlers to settle, all reply
controllers to abort and queued cancellation callbacks to finish before three GC passes.
Both held browser writes remain pending during the first collection check. The check then
releases the writes and delayed script route and checks collection again. A failure saves
a heap snapshot in the temporary directory and names paths that still reach the reply.
The browser test also keeps an intentional callback reference and requires the check to
fail with that callback's name. Ordinary diagrams keep their shared renderer.
Focus on a removed private control returns
to the transcript. Restriction notices follow saved `restricted_tool_refused` failures.
No personal memory-free action is offered: that command choice is not implemented here.
`npm run visual:p4-15-pr3l` uses intercepted HTTP/WebSocket fixtures at 1280 and 390 px.
Native admission stays disabled. See the [display receipt](../../docs/process/p4-15-pr3l/display-receipt.md).

The direct, group and assistant workspace headers show Close only when the authorised
list row includes `canClose: true`. Review opens a native dialog with focus on its title.
Cancel and Escape return focus to the opener. One `{id}` command goes to
`POST /api/conversations/:id/close`. Its pending id and body contain no title or message
and stay in session storage across navigation. Check status reads the original id.
A 409 reloads server facts; 401 or 403 clears protected content. A saved close or its
verified status makes the current transcript read only immediately. The first close
event supplies who closed it and when. History and permitted file reads remain available.
The closed group still offers Participants for reading. Missing names use “Former
colleague”, and its panel offers no add, remove or leave action. A stale choice
with no name uses “A colleague” in its notice.
`npm run visual:screen-p4-6-close` captures both pages at 1280 and 390 pixels with
intercepted replies; it does not qualify a fresh installation.

The assistant workspace opens with the newest 50 posted turns. Later reads start from the
last applied feed position before it accepts overlapping socket rows. It orders
those rows by server position. A socket
`ready` frame says the server has finished replaying rows; the website announces
catch-up only after both the frame and the history pages have been applied. A failed
history read keeps already loaded messages and files. Its retry reads the same chat;
it sends no message. The workspace uses the existing `ReadMarkerStore` for assistant
sessions. It sends the newest eligible rendered message only when the tab is visible,
the transcript is near its end, and catch-up is complete. A changed join uses its own
saved read position. A refused read or socket policy close clears the chat and pending
work. A refused later saved-link page also clears names loaded on earlier pages.
A missing or foreign saved link shows the same neutral unavailable screen.
A socket resync keeps the checked transcript through a failed replacement read. Only a
successful tail read replaces those rows.

A shared chat reader may be outside the group that pays for the work.
`PayingGroupNameStore` clears the previous name before reading `GET /api/chat/groups/:id`.
A 403 here hides the group details. The label says **Paying group: Not available.**
The transcript and live viewer keep their own access checks. A 401 still clears the chat.
The session never displays the group id. [navigation tests](src/app/features/conversations/workspace/panel/navigation.spec.ts) checks these cases
and verifies that a 401 or 403 on chat history still closes the viewer.
The display receipt under `docs/process/screen-p4-6-catchup` records intercepted
read failure, reconnect and unavailable-link screens at 1280 and 390 pixels.

## Assistant chat tail window

`ChatSessionStore` opens an assistant session with `?tail=50` for whole posted turns.
It resumes saved and
socket updates from the returned feed position. A projection replacement also
starts with a fresh tail. `Workspace` requests `?before=<position>&limit=50` near
the top of the transcript. It keeps the prior scroll height and top offset so
prepending a page leaves the visible message in place. An older-page failure keeps
the loaded rows and offers a retry. Access refusal clears protected content.
The [scroll store](state/conversations/workspace/transcript-scroll.store.ts)
keeps a separate position for each older read. A late reply from a previous chat cannot
clear the snapshot saved for the current chat.
The page shows a small loading row during an older read. `workspace-history.spec.ts`
checks both 1280 px and 390 px.
`npm run visual:chat-tail-window` saves tail and older-page pictures at both
widths under `docs/process/evidence/chat-tail-window/` using browser fixtures.

## Folders

| Folder | What it contains |
| --- | --- |
| [src](src/) | Browser startup in `main.ts`, `csp.ts` and `bootstrap/startup.ts`, the page in `index.html` and shared styles in `styles.css`. |
| [test](test/) | `test/conversations/chat-browser.test.ts`, `test/conversations/chat-state.test.ts` and `theme.test.ts`; example pages in `test/pages/live-view-main.ts` and `test/pages/overlays-main.ts`; and the `test/conversations/replay-conversation.ts` helper for Server tests. |
| [state/identity](state/identity/README.md) | Sign-in, returning tabs and the first owner's claim. |
| [state/record](state/record/README.md) | History filters, selected evidence and refusal handling. |
| [state/organisation](state/organisation/README.md) | Organisation tasks, permitted links and the phone menu. |
| [state/navigation](state/navigation/README.md) | Page replacement, workspace entry and the current organisation menu. |
| [state/onboarding](state/onboarding/README.md) | Entry after sign-in, survey progress, drafts, persona review, welcome chat and archive choices. |
| [state/tools](state/tools/README.md) | Registry search and remote and package registration. |
| [state/people](state/people/README.md) | Directory, invitation, member and group stores, requests and status checks. |
| [src/app](src/app/README.md) | Selects pages and puts them inside shared menus. |
| [History](src/app/features/record/history/README.md) | Organisation changes and conversation action history. |
| [chat](src/app/features/conversations/workspace/README.md) | Assistant sessions, colleague chats, files and conversation lists. |
| [elements](src/app/elements/README.md) | Sign-out, chat setup, fact cards, branding and shared styles. |
| [elements/dialogs](src/app/elements/dialogs/README.md) | Shared drawers, sheets, menus and focus handling. |
| [elements/status](src/app/elements/status/README.md) | Messages, activity animations and examples. |
| [claim](src/app/features/identity/claim/README.md) | First-owner setup for a new installation. |
| [core](src/app/core/README.md) | Browser navigation and the live server connection. |
| [features/agents/welcome](src/app/features/agents/welcome/README.md) | Survey steps, saved answers, private persona review and welcome chat. |
| [features/people](src/app/features/people/README.md) | Directory, membership changes, invitations, shared assistants and ownership. |
| [features/tools/elements](src/app/features/tools/elements/README.md) | Requests, progress steps and access messages. |
| [features/tools/integrations](src/app/features/tools/integrations/README.md) | Tool-server lists, details, changed tools and publication. |
| [live-view](src/app/features/computers/live-view/README.md) | Read-only viewing of an assistant's computer. |
| [features/tools/installation](src/app/features/tools/installation/README.md) | Registry search, remote tool-server registration and package safety checks. |
| [memory](src/app/features/memory/README.md) | Search, saving and forgetting of permitted memory facts. |
| [Models and providers](src/app/features/models/providers/README.md) | Provider setup, model choices and model permissions. |
| [organisation](src/app/features/organisation/README.md) | Shared navigation for organisation settings. |
| [My tools](src/app/features/tools/personal/README.md) | The app catalogue, accounts and permissions. |
| [account](src/app/features/account/README.md) | Account identity and settings navigation. |
| [sign-in](src/app/features/identity/sign-in/README.md) | Company sign-in and its waiting and rejection pages. |
| [spending](src/app/features/models/spending/README.md) | Budgets, charges and review of unresolved calls. |
| [features/tools/policy](src/app/features/tools/policy/README.md) | Tool rules and initial person and assistant access. |
| [public](public/README.md) | Files the browser loads directly. |
| [public/chat](public/chat/README.md) | The paper background texture. |

## Switching on a chat provider

Models & providers shows how to finish setting up each OpenAI connection. The
list points to Check status for an unfinished check, the Models step when no
models are enabled, and Test again for a settled model test that did not pass.
A recorded reachability result that did not confirm access lets the owner run
a new free check. An unfinished check still uses its original request id.
When a connection is reachable, a model has answered, and a model is enabled,
the owner can choose it as the default even after member chats are switched on.
Only ready connections offer Pause new calls.
Each provider row has a [chat store](state/models/providers/chat/provider-chat.store.ts).
It reads the current chat default across connections and
sends `select_chat_default` through the bindings route. A `null` default means the
first choice uses binding position zero. Moving an existing choice uses its saved
position and the current revision of the other connection. The drain and switch-on
routes use their own current positions. If the bindings read returns 503, the page
reads it once more. The server uses the same unavailable response when provider
history changes and when it cannot prepare dependencies for another reason. If the
second read fails, the page shows an error and sends no command. HTTP 425 tells
the page that the write stopped while membership was still being applied. The
person can make a new choice after access settles. A lost or uncertain reply
keeps the original command reference and blocks another write until Check chat
setup finds the saved result. The page names permission, connection and model
refusals separately.
