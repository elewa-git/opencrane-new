# Invite and manage a colleague

Journey on a fresh dev stack: NOT RUN

The packaged browser journey is waiting for CI and image approval for the pushed
product commit. Source tests do not qualify the live journey.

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
departure review and server authority checks. It adds no dependency or event type.

## Limits

Two-second socket cutoffs, shared-work reassignment, no-assistant invitations and
rejoin cases are outside this slice. No independent review has been run here.
