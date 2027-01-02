# Desktop viewing sessions

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Computers](../README.md) › Desktop viewing sessions

**Checking access while someone watches**

Request a desktop view → **Keep checking permission** → Close the view

Permission to watch a desktop can change while the picture is on screen. This part gives the
viewer a short-lived ticket, keeps checking their access and stops the pictures when the
session ends.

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

The desktop connection uses these sessions to decide when pictures may be sent, and the
website hides a picture that has expired.

The [desktop route](../view.ts) owns the WebSocket and records viewing events.
[Computers](../../../../../libs/computers/viewing/README.md) checks access and
defines the [stages and outcomes](../../../../../libs/computers/viewing/src/view-timing.ts)
that Server may record.
[Protocol](../../../../../libs/protocol/computers/viewing/README.md) defines
the notices Web uses to hide an expired picture.

### Business logic

```mermaid
flowchart TD
  decision{"Is viewing permission current?"} -->|Yes| yesPath["Send desktop pictures"]
  decision -->|No| noPath["Pause the pictures"]
```

- Each ticket belongs to one browser and has an expiry time.
- Pictures pause whenever permission needs checking again.
- Timing records leave out pictures and tickets.

## How to run or test it

Run the ticket and delivery tests from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/computers/viewing/sessions/view-sessions.test.ts apps/server/test/computers/viewing/delivery/view-delivery.test.ts
```
