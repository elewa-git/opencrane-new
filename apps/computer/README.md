# Assistant computers

[OpenCrane](../../README.md) › [Applications](../README.md) › Assistant computers

**Running an assistant's computer**

Start or wake the computer → **Work on the request** → Report progress and results

## What this is

An assistant needs its own place to run commands, create documents and keep files. This app
gives each personal or shared assistant one private cloud computer that it uses across its
chats. Files and saved context from personal chats stay on its disk while it sleeps.

## Where it fits

This package belongs to the personal computers layer.
[apps/ops](../ops/README.md), the background workers, starts and pauses computers in
[Kubernetes](../../GLOSSARY.md#kubernetes).
[apps/server](../server/README.md) sends chat turns, approved personas and files,
and forwards the desktop view.
AI calls, reviewed tool calls and supervised HTTPS requests go through the gateway.
The assistant names this gateway when explaining what it can do.

```mermaid
flowchart LR
  ops["apps/ops<br/>background workers"] -->|starts and pauses| computer["apps/computer<br/>Codex, shell and read-only terminal"]
  server["apps/server<br/>back end"] -->|sends work, persona and files| computer
  computer -->|reports results and access refusals| server
  computer -->|sends personal or company calls and web requests| gateway["agentgateway<br/>AI gateway"]
  computer -.->|reads shared checks| events["libs/events<br/>session settings, IDs and digests"]
  computer -.-> protocol["libs/protocol/json<br/>message validation"]
  computer -.-> isolation["libs/isolation<br/>process protection"]
  computer -.-> callers["libs/computers/private-callers<br/>private caller checks"]
  computer -.-> routing["libs/models/routing<br/>model routing"]
```

### Business logic

- Anyone who can read a chat using the computer can watch its whole desktop and terminal,
  but they cannot control it.
- The terminal hides secrets it recognises, but viewers should not assume that every private
  detail on the desktop is hidden.
- Stopping a shared assistant's work clears its unsent private reply, while a reply from a
  personal chat with Memory on is kept for delivery.
- After a restart, the computer resends unconfirmed reports without repeating private work
  whose outcome is uncertain.

## What it is responsible for

- Build the computer image with Codex, a desktop and document tools.
  Keep its source readable by the separate users that run those tools.
- Give personal assistants their approved identity and the tools allowed for each turn.
- Run the bridge that receives work and reports its progress.
- Keep the assistant's files and saved model context for personal chats while it sleeps.
- Place scanned uploads in the workspace and report new or changed published files.
- Show commands, live output, exit results and duration in the read-only desktop.
  Mask command details in the same way as chat Activity. Hide recognised secrets,
  binary data and very long output lines before they reach the desktop or screenshots.
  Check new secret values before each command produces output.
  Keep supervisor secrets out of the bridge process.
  Keep the original command results available to the assistant for its work.
- Run the assistant, file tools and desktop as separate users with limited access.
- Check short-lived passes and private callers before AI or reviewed tool calls.
  Use the turn pass to route a personal test reply through the same gateway.
- Reuse shared ID checks for turns and tool references, and digests for file checks.
- Keep waiting tool calls for checked retries without inventing a new request.
- Save personal Memory replies for delivery after a restart.
- Isolate shared and routine turns and clear their private replies when work ends.
- Check live process identities and protect private processes from dumps.
- Check the image's [licences](licences.json) against the [reviewed notices](reviewed-licences.json)
  before publication.

Not built yet:

- Let people take control of the desktop.
- Enable live private memory tools or automatic routines.
- Enable native child tasks or approvals in ordinary turns.
- Open a browser window for the member to watch.

## Processes it handles

1. **A computer starts.** It prepares private folders and starts the agent, desktop
   and bridge. It reports readiness when the required services respond.
2. **A person sends a message.** The bridge gives the model its approved identity
   and computer instructions. It supplies the current tools separately so they
   can change without losing chat history. The bridge runs the request and sends
   progress, results and changed file details
   to the server, which checks files before sharing them. Workspace reads keep every
   output chunk, including when a slow process first returns no output.
   The terminal shows checked output lines and a note that some output is hidden.
   It shows a clear message while no command runs.
   Interrupted commands keep their elapsed duration.
   If the model reaches its response length limit, the bridge reports that reason
   without saving the provider’s error text.
3. **A person uploads a file.** The server scans it and sends accepted bytes to the
   bridge. The bridge places them in the assistant's workspace.
4. **A computer resumes.** Its disk still holds the assistant's files and personal chat threads,
   including chats with Memory on.
   A container restart refreshes the supervisor's saved process identity.
   Only the container's first process can start the supervisor.
   The bridge resends unconfirmed reports without repeating uncertain private work.
5. **The server asks work to stop.** The computer interrupts the requested work.
   Stopping a shared or routine turn clears its buffered private reply. Personal Memory
   replies remain saved for delivery after the server reconnects.
6. **A command fetches a website.** In a personal chat, `opencrane-web` asks the bridge
   to fetch it through the organisation’s gateway. The gateway checks the optional
   domain list and current access. The bridge checks the website’s certificate before
   asking for each page, including after a redirect. Up to four requests run together.
   Further requests wait for a free place. The bridge removes replies after one minute.
   If reply storage fills up, it returns a clear error. Other shell commands still
   cannot open network sockets.

## How to run or test it

These commands need Docker and the local cluster from
[infra/devbox](../../infra/devbox/README.md). Run them from the repository root:

```sh
nice -n 10 npm run build:image -w apps/computer
nice -n 10 npm run test:image -w apps/computer
nice -n 10 npm run typecheck -w apps/computer
```

The image tests use [Auth](../../libs/auth/main/README.md) to issue temporary passes.
The build needs the Linux Codex downloads. It runs image checks and updates the saved
computer image setting. [README.robot.md](README.robot.md#build-and-check) lists
focused checks and the separate CI test image.

## Folders

- [Computer processes and assistant prompts](src/README.md)
- [Session and image tests](test/README.md)

## Where to read more

- [Application index](../README.md)
- [README.robot.md](README.robot.md): security contracts, image settings and test details.
- [apps/ops](../ops/README.md): computer starts, pauses and recovery.
- [apps/server](../server/README.md): chat requests and reports.
- [Why Codex runs inside each computer](../../docs/adr/0003-harness-codex.md).
- [Why a sleeping computer keeps its disk](../../docs/adr/0006-computer-disk-and-live-view.md).
