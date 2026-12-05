# Invite and manage a colleague

Journey on a fresh dev stack: FAIL

Two fresh slot-1 packages ran against product commit `7e8c6088d`. Both used
CI-approved application and scanner images. Both slots were torn down after logs
and screenshots were saved. The dev-box host-risk switch was recorded for each
install because this host has swap.

The first attempt failed in the browser driver: it navigated away before the join
page finished checking membership. The corrected driver waited for that page.

The second attempt passed the desktop invitation, account refusal, assistant chat,
role changes, ordinary-member refusal, owner protection and private-history checks.
It opened a live computer viewer. Removal then refused to proceed because the
stand-in package lacked the routines read table. Its checkpoint was missing, so
the departure review correctly stayed incomplete. No removal event was saved.
Mobile checks and expired invitations were not reached.

The package fix starts the existing routines read-table worker in every model
mode. Routine execution stays disabled. A new fresh run will use images approved
for the exact pushed fix. Source tests do not qualify that live journey.

## Required browser steps

At 1280 and 390 pixels on a fresh slot-1 package:

1. An admin creates and copies an invitation in People.
2. Another account is clearly refused. The matching account joins, receives a
   personal assistant and completes a chat.
3. An admin changes Member to Admin and back. An ordinary member and changes to
   an owner are refused.
4. Removal shows that it cannot be undone. After confirmation, fresh requests,
   open sockets, viewers and tool credentials stop working within 60 seconds of
   the saved removal event. Private history remains private.
5. An expired invitation is clearly refused.

## Source evidence

The first test commit failed on the existing assistant selector and the missing
removal warning: two expected failures and 37 passes. After the change, both
changed files passed all 39 tests.

The implementation removes the assistant selector, its signal and its change
handler. It reuses the existing invitation command, member role controls,
departure review and server authority checks. It adds no dependency or event type. Package backup and restore keep the routines
read table with the other projections; older stand-in backups remain readable.

## Limits

Two-second socket cutoffs, shared-work reassignment, no-assistant invitations and
rejoin cases are outside this slice. No independent review has been run here.
