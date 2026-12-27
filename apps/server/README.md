# Server

[OpenCrane](../../README.md) › [Applications](../README.md) › Server

**Handling sign-in, chats and settings**

Receive a browser request → **Check the person's access** → Save, reply or pass on work

## What this is

People need one place to sign in, chat with assistants and manage their organisation. Server
handles these requests from the website and checks access before it shows private
information or saves a change. It also sends chat work to the right assistant computer.

## Where it fits

```mermaid
flowchart LR
  web["apps/web<br/>member interface"] -->|sends requests and opens chats| server["apps/server<br/>public API"]
  server -->|delivers work and receives replies| computer["apps/computer<br/>isolated agent runtime"]
  server -->|signed service commands| gateway["Agent Gateway"]
  server -->|private key check over mutual TLS| gateway
  server -->|saves events| log["NATS JetStream<br/>silo event log"]
  server -->|reads current views| db["PostgreSQL<br/>read tables"]
  server -->|checks identity and access| auth["Zitadel and OpenFGA<br/>identity and permissions"]
  server -.-> chat["libs/conversations and libs/agents<br/>chat and onboarding"]
```

### Business logic

- Server sends work to assistant computers, while assistants make their AI and tool calls
  through Agent Gateway.
- Uploaded files are inspected and scanned before they are stored.
- Watching an assistant's desktop does not let a person control it.
- If renewing a personal tool connection fails, the other tools in the chat stay available.

<details>
<summary>Technical details</summary>

The back end for OpenCrane sign-in, conversations and organisation settings.
It checks access, saves changes in the [event log](../../GLOSSARY.md#event-log-event-store)
and passes assistant work to the right computer.
Welcome checks for a usable model before opening assistant chat.
After welcome, the server checks model permissions and available payment options.
A separate program checks spending pages and enforces the tool rules with Approver.
A failed personal tool renewal leaves other chat tools available.
Chat and My tools flag apps that need an admin to finish sign-in setup.
Renewal releases its database connection while the tool provider replies.

[Web](../web/README.md) sends requests to Server and keeps chat connections open.
[Server](src/computers/sandbox.ts) gives [assistant computers](../computer/README.md) short-lived access.
The server uses [People](../../libs/people/README.md) to match accounts to members.
[Conversations](../../libs/conversations/README.md) saves messages and reads chat history.
[Agents](../../libs/agents/README.md) supplies welcome questions and creates shared assistants.
[apps/ops](../ops/README.md) updates the read tables from saved events.
[Isolation](../../libs/isolation/README.md) checks Pod ownership and prevents memory dumps.
[Server checks the installation](src/qualification/README.md) before releasing private Memory.
[Agent Gateway](../agent-gateway/README.md) handles outside connections. Server
uses its [command port](../agent-gateway/src/commands/README.md) for signed commands
and a separate [encrypted connection](../agent-gateway/src/credentials/README.md) for personal keys.
Gateway keeps the reader for approved calls when Server starts the private listeners.

</details>

## What it is responsible for

- Sign people in and keep their browser sessions.
- Use [Tools](../../libs/tools/README.md) for registration, discovery, saved grants,
  hosted startup checks, grant changes, access explanations, accounts and approval checks.
- Check consent and the browser session before Tools connects or reconnects an account.
  Use [Account setup](../../libs/tools/account-setup/README.md) to save a key without a reader.
  Record safe failure categories so operators can find which sign-in step failed.
- Check access before returning private information or saving changes.
- Serve verified pilot restores with writes and assistant work held.
- Deliver assignments, chat, replies, tool approvals and the stops that Models finds for a turn.
- Check a member’s access before showing the outcome of an approved call.
  Check the [company credential record](../../libs/events/tools/credentials/README.md) for a company call.
  Save short computer failure reasons so the website can explain a model response limit.
- Deliver the owner's approved onboarding persona to their personal assistant.
  Save replies and checked files from personal chats with Memory on.
- Show each signed-in member their account, budget and model use, tools and connections.
- Use [Models](../../libs/models/main/src/admission/chatgpt/plan-client.ts) to link a
  personal ChatGPT subscription when the operator has enabled it.
  Show the models available to that member and any current limits on their plan.
  In offline tests, offer the plan as a payer only after one private test reply.
  Confirm the choice for the same sign-in before saving the message.
  Explain refusals and lost replies from the first test onwards.
- Save their own Ask or Block choice for each tool and apply it to later chat calls.
- Use [Files](../../libs/files/README.md) to inspect and scan uploads before storing them.
- Check chat access before opening a desktop view or saving a screenshot.
  [Computers](../../libs/computers/README.md) handles wake requests, views, screenshots and web settings.
  Refuse signed-out view requests without adding events, and audit signed-in refusals.
- Let admins search the public MCP Registry by name. An admin chooses a remote
  address before the usual registration, review and publication checks.
  [Tools](../../libs/tools/catalogue/README.md) checks the listed addresses with Isolation.
- Manage members, groups, ownership, tool servers, web access, spending and provider settings.
- Return permitted history, saved results, memory facts and routine details.
- Ask [Projections](../../libs/projections/README.md) about saved routines before removing a member.
- Deliver the member’s reviewed Memory tools in personal assistant chats.
- Run [Approver](../approver/README.md) while [Budget](../budget/README.md) holds the writer lease.

Not built yet:

- Let people take control of an assistant's desktop.
- Start private tool instances or call tools from hosted images.
- Run automatic routines.
- Run nightly memory upkeep.

## Processes it handles

1. **A person joins.** The sign-in service checks their identity.
   A fresh sign-in gives the browser a session for the current installation.
   The server records their first-owner claim or accepted invitation.
   The first owner's People page and invitation wait briefly for their new permissions.
2. **A person sends a message.** The server saves readable prose in the event log and sends assistant work to the
   right computer. Replies arrive as live updates, and the person can stop the work.
   People can also chat with each other without starting assistant work.
3. **An assistant makes a call.** The AI gateway asks the models process whether
   access and spending rules allow it. Charges count when usage is reported.
   Before a planned stop, the writer checks for a last report from the gateway.
   A call can take spending over the limit. New paid calls then pause.
   [Tools](../../libs/tools/approvals/README.md) finds approval requests by saved
   event position so earlier chat messages do not need to be replayed.
   With a connected provider, the process reads its private key for an admitted call.
   An admin can choose a reachable connection with a passing model test as the chat default.
4. **A person uses a tool.** A reviewed tool may need their approval before it runs.
   Server asks Tools to save personal choices. It checks access again before allowing work.
   A personal account can use browser consent and reconnect after a refused refresh.
   The broker checks and records each release of a token from the secret store to a tool.
   In a personal chat, the assistant can recall, save, correct or forget that member’s
   facts. A checked empty Recall lets the assistant save its first fact.
   [Memory history](../../libs/memory/history/README.md) shows `INV-12` before a pinned `INV-12-001`.
   Recall checks only the results and the facts they rely on.
5. **An admin changes settings.** The server checks their rights and saves the change.
   Web access uses the [latest saved domains](../../libs/computers/destinations/README.md).
   Other settings update read tables. The website can check a lost reply without saving twice.
   The background tool installer remembers which events it has read while the server runs.
   Later tool checks do not make it read that old history again.
6. **A person opens their data.** The server loads the requested history, files or
   memory facts, then checks current access before replying.
   Losing access prevents further private reads.
7. **A person uploads a file.** The server checks its type and scans its contents.
   If the scan finds no malware, the member can send the file even when an update
   to the virus list is overdue. The chat shows a warning in that case.
8. **A person views a desktop.** The server checks whether they can read the chat.
   Losing chat access ends the view within two seconds.

## How to run or test it

Start the full system using the [dev stack guide](../../infra/dev-stack/README.md).
With that stack's settings, run these commands from the repository root:

```sh
npm start -w apps/server
npm run models -w apps/server
nice -n 10 npm run typecheck -w apps/server
```

[README.robot.md](README.robot.md#contract-and-verification) lists focused tests.
The server and models process need the services and settings described there.

## Where to read more

- [Entry points and request handlers](src/README.md)
- [Request and recovery tests](test/README.md)

- [Application index](../README.md)
- [Chat](src/chat/README.md): conversations and assistant work.
- [Files](src/files/README.md): uploads and assistant files.
- [Members](src/members/README.md): invitations, groups and ownership.
- [Models](../../libs/models/README.md) checks AI access, tool rules, limits and charge reviews.
- [Why NATS holds the event log](../../docs/adr/0001-event-store-nats-jetstream.md).
- [Glossary](../../GLOSSARY.md): shared words used in these guides.
