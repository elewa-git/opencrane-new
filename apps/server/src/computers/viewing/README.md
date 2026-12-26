# Desktop viewing sessions

Keep a member's read-only connection open only while they may see the desktop.

## What it is responsible for

Issue and redeem short-lived tickets. Pause desktop traffic when permission
needs to be checked again. Stop sending pictures when the session ends.

## Main files

- [View sessions](view-sessions.ts) tracks tickets and open connections for this Server.
- [Ticket fields](view-sessions.types.ts) tie a ticket to one browser and set its expiry.
- [A live session](view-session.ts) schedules access checks and stops a single viewer.
- [Delivery](view-delivery.ts) checks the lease and available space before sending bytes.
- [Timing](view-timing.ts) records delays without recording any pictures or tickets.

## How it connects

The [desktop route](../view.ts) owns the WebSocket and records viewing events.
[Computers](../../../../../libs/computers/viewing/README.md) checks access and
defines the [stages and outcomes](../../../../../libs/computers/viewing/src/view-timing.ts)
that Server may record.
[Protocol](../../../../../libs/protocol/computers/viewing/README.md) defines
the notices Web uses to hide an expired picture.

## How to run or test it

Run the ticket and delivery tests from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/computers/viewing/sessions/view-sessions.test.ts apps/server/test/computers/viewing/delivery/view-delivery.test.ts
```
