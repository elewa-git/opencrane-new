# Computers

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Computers

**Watching an assistant at work**

Open an assistant's chat → **View its desktop** → Save a screenshot

Seeing an assistant's desktop helps people follow what it is doing. This part opens a
read-only view for people who can read the chat and lets them save screenshots. Early steps
for taking control exist, but production refuses control requests.

## What it is responsible for

- Lists computer status for owners and admins.
- Opens a view of a running computer for people who can read its chat.
- Keeps checking access while the desktop is visible.
- Saves authorised screenshots through the normal file checks.
- Reads saved control requests, including paused and failed results, for chat participants.
- Records control intent when explicitly enabled and helps check that computer work has stopped.
- Saves one short writer lease after quiet proof, renews it within its original deadline, and saves Return.
- Saves refused control attempts separately from the computer, without interrupting work.

Each [computer](../../../../GLOSSARY.md#computer) belongs to one assistant. A personal assistant has its own; a group's assistant uses one shared computer. Viewing holds one place while the connection opens and until it ends. Losing chat access ends the view within two seconds, even while another access check is slow. A later invitation alone does not restore desktop or file access. Starting a turn or receiving a file does not remove viewing access.

You can save and reopen a screenshot in your personal assistant chat. The server checks your chat access, opens a temporary connection to the computer and scans the picture. It checks access again when it saves the [file](../files/README.md). People who join a conversation later can see only files and screenshots from their latest join onwards.

The desktop route checks the session, organisation, origin and request token
before parsing the submitted JSON. It keeps failed membership lookups private.

When enabled, a control request must name the current requester's message and current computer. Pending intent prevents new work and new AI passes. Authorised viewing, an explicit request to stop a reply and denying an approval remain available. Reading control status does not touch the computer or grant control.

The chat connection sends a signed request to stop work, including to an idle computer. Slow history reads, uploads and replayed reports do not delay it. The immediate reply applies only to that connection; if a turn finishes during signing, the server checks again before resuming reports. It can then ask the root supervisor, the computer's process manager, to stop executors while reports wait. It records pausing after both replies are checked. It records paused only when the current bridge and supervisor both prove that work is quiet. A separate saved lease can then name one requester and one writer session.

The server checks that requester's access again after reading the computer. A clock change cannot make the saved lease last longer.

## Main files

| File | What it does |
| --- | --- |
| [routes.ts](routes.ts) | Lists computers for organisation admins. |
| [sandbox.ts](sandbox.ts) | Runs Kubernetes commands to check the Pod and deliver a short-lived credential for chat. |
| [view.ts](view.ts), [viewer sessions](viewing/README.md), [view-access.ts](../../../../libs/computers/viewing/src/view-access.ts) | Opens desktop views and checks current rights. |
| [view-session.ts](viewing/view-session.ts), [view-sessions.ts](viewing/view-sessions.ts), [view-lease.ts](../../../../libs/computers/viewing/src/view-lease.ts) | Track opening places, sessions and short access-check lifetimes. |
| [desktop.ts](desktop/desktop.ts), [rfb.ts](../../../../libs/computers/rfb/src/rfb.ts), [view-delivery.ts](viewing/view-delivery.ts), [view-timing.ts](viewing/view-timing.ts) | Carry read-only desktop pictures, limit waiting data and log timings from the viewing lease. |
| [screenshots.ts](screenshots.ts), [capture.ts](../../../../libs/computers/rfb/src/capture.ts) | Capture one desktop picture and submit it as a file. |
| [takeover-routes.ts](takeover-routes.ts), [takeover.ts](../../../../libs/computers/control/main/src/takeover.ts), [control-status.procedure.ts](../../../../libs/computers/control/main/src/control-status.procedure.ts), [stop-executor.ts](desktop/stop-executor.ts) | Read or request control preparation and ask the supervisor to stop work. |
| [takeover-refusals.ts](../../../../libs/computers/control/main/src/takeover-refusals.ts) | Saves refused attempts and recovers their original result on retry. |
| [Writer commands](../../../../libs/computers/control/leases/src/writer-lease.ts) and [sessions](../../../../libs/computers/control/leases/src/session.ts) | Save the lease and return. Check which local session may send input. |

## How it connects

The website uses these handlers for desktop views, screenshots and the computer list shown
to owners and admins.

```mermaid
flowchart LR
  server[Server] --> computers[Desktop views and capture]
  chat[Chat] -->|delivers pause requests| computers
  assistant[Assistant computer] -->|sends desktop pictures| computers
  computers -.->|checks access and desktop messages| library[Computers library]
  computers -->|saves screenshots| files[Files]
```

### Business logic

```mermaid
flowchart TD
  decision{"Can this person still read the chat?"} -->|Yes| yesPath["Keep the desktop visible"]
  decision -->|No| noPath["End the view"]
```

- Viewers see the whole desktop, which the assistant uses across its chats, so private
  details may be visible.
- Screenshots are scanned, and access is checked again when they are saved.
- Work counts as paused only when the current connection and supervisor both prove it is
  quiet.

<details>
<summary>Technical details</summary>

[Desktop event checks](../../../../libs/events/computers/viewing/src/views.ts) define
the reasons the proxy records when it refuses a view or closes a session.

The [server](../../README.md) registers these requests. [Chat](../chat/README.md)
delivers pause requests. [Server commands](desktop/README.md) open streams and
ask the supervisor to stop work. The
[assistant computer](../../../computer/README.md) supplies desktop pictures over
the private Kubernetes connection. The [Computers library](../../../../libs/computers/README.md)
checks conversation access and computer identity, handles desktop messages
and captures screenshots. It also reports [when permission expires](../../../../libs/computers/viewing/src/view-lease.ts).
[Isolation](../../../../libs/isolation/workloads/kubernetes/README.md)
prepares the commands and checks Pod ownership. Server opens the command and
passes the credential through standard input, outside the command arguments.
[Desktop delivery](viewing/view-delivery.ts) sends a [pause notice](../../../../libs/protocol/computers/viewing/README.md)
once when access lapses and waits for a new deadline before passing on pictures.
Server logs the result without recording the ticket or picture. [Files](../files/README.md) scans and saves
screenshots.

</details>

### Not done here

[Background workers](../../../ops/README.md) start, pause and replace computers. Production still refuses control requests. The writer socket is not yet connected to the desktop, and fresh-computer recovery remains later work.

Browse [all server entry points and request handlers](../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/computers/viewing/live-view.test.ts
```
