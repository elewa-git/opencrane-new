# Organisation navigation contract

For people, read [README.md](README.md) first.

The [overview store](../../../../state/organisation/overview.store.ts) reads `GET /api/org/overview` and preserves server row order.
[Protocol](../../../../../../libs/protocol/organisation/overview/src/overview.ts) checks the response.
The response has `rows`, `next`, `sources`, `viewer` and `capabilities`.
An unrecognised task priority, source, action or status fails the read and
leaves the previous list and menu in place. Dates must be valid before a
result can count as a successful check.
The page uses source names in place of people when the response has no authorised
person name. Publication and routines stay unavailable until their reads exist.
Ready rows appear in a separate evidence section only when their source is current
and both the source and row have valid dates. Provider rows use the safe id in
their supplied `/org/providers/:id` address. The action opens
`/org/models?provider=:id`, where the Models page shows that provider's row.
After the last page, a current, dated provider source with no provider rows offers
Connect a provider to viewers with Models access. Other tasks stay visible and the
all-clear is hidden. A successful provider check does not confirm chat activation.

An invalid saved cursor restarts at page one once. A failed refresh keeps the
last loaded page and its checked time. A 401 or 403 clears rows and hides the
organisation navigation. A late reply cannot restore rows or links after refusal.
Leaving the page aborts an outstanding request and cancels the return of
keyboard focus to Refresh. On the overview route, the shell starts with no organisation links and uses the
response's viewer and capability flags. People, providers, spending, integrations,
routines and history each need their own read flag. Overview needs a successful
Owner/Admin overview read. A 503 keeps links from an earlier successful read.
Other organisation pages keep their own access checks and content.
Actions map API evidence paths to browser pages; no API path is a page link.
Memory and routine history actions accept only a checked 32-character public
reference and open the matching Change history search.
Failed refreshes place the Refresh action in the stale notice and move keyboard
focus there when the earlier Refresh action had focus.

`npm run visual:p4-27-pr14` builds the website and captures twelve intercepted
states at 1280 and 390 pixels. The images and result are in
`docs/process/p4-27-pr14/`. They do not qualify a live installation.
`npm run visual:p4-27-pr15` captures the full and restricted navigation and a
visible routine row at both
widths in `docs/process/p4-27-pr15/`. It uses an intercepted overview read.
