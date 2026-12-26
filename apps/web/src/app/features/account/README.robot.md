# Personal settings contracts

For people, read [README.md](README.md) first.

The [account store](../../../../state/account/account.store.ts) reads `GET /api/account`
with no-store, refuses redirects and checks the reply against `accountResponseSchema`.
The [page](profile/account-screen.component.ts) shows verified sign-in claims, the configured provider
and organisation label, the member's role and the source of each group membership. A null
group list shows Group memberships are updating and leaves the other details visible. Missing
name, email or organisation label shows Not provided. Assignment and welcome links come from
the reply. Assigned comes from the checked personal assistant creation. The membership record
says whether an assistant was requested. Workspace checks chat availability separately.
The page offers My tools for all admitted members, including those without a personal assistant.

An expired session or membership refusal hides all private details and panels. An unavailable
read offers a fresh GET. The page aborts old reads on navigation and sign-out. It discards private
details when the tab is hidden or the browser caches the page for Back navigation. On return it
reads the account again before opening new budget and ChatGPT connections.
The [settings shell](personal-settings-shell.component.ts) renders desktop navigation and the phone menu.
Its [stylesheet](personal-settings-shell.component.css) imports the shared layout first.
[Personal pages](../../../../state/navigation/personal-pages.ts) name Account, Preferences, Assistant and My tools routes.

The [connection store](../../../../state/account/plan/chatgpt-connection.store.ts)
reads `/api/me/chatgpt` only after the Account read succeeds.
The same control appears on Spending after the admin read succeeds. On Account an expired ChatGPT session
clears the page. A ChatGPT access refusal rechecks membership and preserves the failed connection
when membership is still valid.
The return query can explain an interrupted flow. Only a fresh authenticated read can show a
linked account. No plan quota is inferred from spending.
The connected state names the organisation as the default payer. It explains
that the member can choose their plan before sending when chat offers it, and
links to Manage usage in ChatGPT. The shared protocol filters stale usage and expired reset
times. The card gives each confirmed window its own labelled meter of the remaining
percentage and a local reset date and time. When the provider reports manual resets,
the card shows the count and any reported expiry dates independently of the windows.
When some expiry dates are missing, the card says how many the provider supplied.
All times on the card include the browser’s local offset at that instant. Usage ages
out on the open page without another request. Missing windows show “Limits unavailable
in OpenCrane” and explain that the local Codex app is separate. The only source of
these limits is the status response. Disconnecting removes the link.

Account and private chat share [the usage display](elements/usage/README.md) and [the expiry check](../../../../state/account/plan/current-plan-usage.ts) to show
the same limits and retire them at the same deadlines. The private chat budget
card accepts updates only for the member who opened the workspace. In this view,
the meter shows what that member has spent against the monthly limit. Other
members can exhaust a shared limit before this person reaches it.

The [budget store](../../../../state/account/account-budget.store.ts) subscribes to
the existing `chat-context` socket with `budget: true`. The [budget card](elements/budget/account-budget.component.ts)
shows the assigned monthly limit, the member’s own used and remaining cents,
per-model amounts and the UTC reset date. The remaining budget meter uses the
server’s `leftCents` and `limitCents`. It appears only for a known remaining amount
and a positive limit. It measures OpenCrane spending in euros. The provider sets
its own usage limits. Null limits show “No limit set” and ask an owner. One note explains that only reported charges count, totals round up for display and limits can be shared. A closed connection
clears amounts. A budget policy refusal clears private details and panels immediately, then
one Account read distinguishes an expired session from a membership refusal. If the read still
confirms membership, the person can retry without automatically reopening the refused socket.
Normal socket reconnects subscribe again. [The budget test](elements/budget/account-budget.component.spec.ts) covers display, live replacement,
refusal and switching between signed-in accounts.

[My tools](../tools/personal/my-tools.component.ts) creates a
[store](../../../../state/tools/personal/my-tools.store.ts) for each visit. It reads `GET /api/my/tools` to show each registered server by name
and the member's status. Search and popular shortcuts use [the app catalogue](../../../../state/tools/register/featured-apps.ts)
for local matches. Office 365 aliases also find individual Microsoft services.
The Odoo shortcut matches names such as Odoo Sales and Odoo Accounting.
[The logo](../tools/elements/app-logo.component.ts) shows a local mark beside the visible name in both shortcuts and
results. Only known names select a file in `public/app-logos`. Unknown names use
their initial. The decorative mark conveys no information about approval or access.
A missing app moves focus to the task description after prefilling the name.
Matches retain each actual server's permissions. A missing app can prefill an
unsent request. Existing request text takes priority. A matching chat link
puts its app first. Tool permissions load when the member opens that app's choices.
When `setupRequired` is true, the page shows Waiting for setup. A saved account
can still be revoked. When setup is available, an unavailable previous OAuth
account shows Needs your attention and Reconnect, which opens consent again. Connect opens the personal account form for that server. OAuth servers use
[the sign-in form](../tools/personal/oauth/personal-oauth.component.ts), a [store for this visit](../../../../state/tools/personal/oauth/personal-oauth.store.ts),
the shared protocol schemas and the
[personal OAuth API](../../../../../../docs/api/personal-oauth.md). [The scope list](../../../../state/tools/personal/oauth/oauth-scopes.ts)
explains known scopes beside their exact names and shows the sign-in host.
The tab stores a
random profile id and, after review, the consent link and scopes. Reload restores
a link for at most ten minutes. Both status and recovery name this server and
profile. A replaced attempt in another tab cannot confirm the current sign-in.
A refused start permits a new attempt.
An uncertain save keeps the original connection check. Cancelled consent allows
a new attempt.

A chat link with `?serverId=<id>&conversation=<id>` opens the matching row if
the member can manage that connection. Both ids must pass the shared record id
check and occur only once for the conversation link to work. The tab keeps the
conversation id, random profile id and ten-minute deadline with reviewed consent
for the requested server. The provider link omits the referrer. Return to chat
offers the original conversation only for a matching, timely OAuth completion
or after the person selects their verified key. Other successful sign-ins link
to `/workspace`. The workspace checks chat access. The return link never carries
message text or sends a message. Completion and cancellation clear the saved
consent.

The [key store](../../../../state/tools/personal/credentials/personal-key.store.ts) reads and clears the
password field before validating the input. It saves only the kind of change,
profile ID and original reference in the tab. Checking the status of a lost
save reads that change and its profile without sending the key again.

Manage connection opens the member's saved profiles, including after a grant is
removed. Saving a choice or revoking a key refreshes the tool statuses.
[Assistant choices](../../../../state/tools/personal/credentials/key-assistants.store.ts) keep an uncertain
selection with its original reference. The status check reads the result before
refreshing the list. [Tool permissions](../tools/personal/permissions/tool-permissions.component.ts)
show saved Allow, Ask or Block. The [store](../../../../state/tools/personal/tool-permissions.store.ts)
saves only Ask or Block
choices through `/api/my/tools/:serverId/permissions`. A missing choice shows
Organisation default. Each save uses the last saved position; a conflict or lost
reply asks the person to reload before another change. The shared [request form](../tools/elements/requests/addon-requests.component.ts) sends a generated request id,
name, purpose and optional HTTP(S) link to `/api/my/addon-requests`. The list
shows only the signed-in member’s requests and their saved outcomes. Refresh
requests loads later decisions. Added links return to the matching tool.

The [saved connections panel](../tools/personal/connections/tool-connections.component.ts)
opens a [store](../../../../state/tools/personal/connections/tool-connections.store.ts) that reads `GET /api/my/tools/:serverId/profiles` with 20 rows
per page. Profile rows contain safe profile ids and status. Selected is
shown separately and never means a grant. A blocked profile stays visible.
The page ignores a detail reply after another profile is chosen. It reads a
profile's safe detail before showing Revoke. The review names the tool and safe
profile id and explains the local effect and the provider limit. It sends one change reference and saved
profile revision. It saves the profile id and change reference in session storage
before POST, under `my-tools-revoke:<serverId>`. A return visit restores them.
A lost reply keeps that reference and only checks its original status. A 404
stays unknown and does not unlock another revoke. A refused read
clears rows, detail, review and pending reference before late replies can render.
[Assistant choices](../tools/personal/credentials/key-assistants.component.ts) show labelled checkboxes below each saved key. It reads the
current selection settings, the person’s assistant from `/api/chat` and shared
assistants from `/api/assistants`, keeping only those with `canStartSession`. With
no saved list it checks only the personal assistant. Editing requires the selected
key. It sends one ordinary selection command with `allowedAssistantIds` and the
current revision; it never sends an owner id. A lost reply keeps only its original
change reference under `key-assistants:<serverId>` and offers a status GET. A conflict
reloads the saved list and selected profile before another edit. A stale row cannot
select its old key by editing consent. Page Refresh reloads the consent panels as well
as profile rows. Confirmed consent saves update the selection revision locally;
they do not refresh the profile inventory. Original receipt checks reload only consent.
Definite input and body-size refusals clear the unpublished change
reference; uncertain outcomes still require the original receipt. Failed reads, writes
and receipt checks report only fixed operation and cause categories to the browser
console. They never log exception messages, account fields or response bodies.
Connect opens [the key form](../tools/personal/credentials/personal-key.component.ts) on the same page.
It loads the reviewed connection settings, accepts a password input and clears it
before waiting for POST. A successful own-profile read shows the verified account.
Use this key calls the existing explicit selection command. Lost save or selection
replies retain only a profile id, change reference and operation kind under
`personal-key:<serverId>`; Check status never resends. Input is also cleared on access
loss, server change and destruction. No key is read back or stored in the browser.
The [personal-key API](../../../../../../docs/api/personal-keys.md) defines the contract.
`npm run visual:screen-p3-8-bearer` uses intercepted replies at both widths.

The Assistant page links to `/welcome/persona`. That screen checks four saved
survey steps and the current revision before offering approval. The Assistant
page itself still has no assignment or editing controls. Account has no preferred-name editor yet.
