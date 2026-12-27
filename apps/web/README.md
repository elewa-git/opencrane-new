# apps/web

[OpenCrane](../../README.md) › [Applications](../README.md) › Web

**Using OpenCrane in a browser**

Sign in to workspace → **Chat or adjust settings** → View live and saved updates

## What this is

People need a simple way to work with their assistant and colleagues. This website lets them
chat, share files and watch an assistant's computer, while owners and admins can also manage
the organisation. It shows the saved state, and the server and gateway still enforce access
and spending rules.

## Where it fits

```mermaid
flowchart LR
  browser["Person's browser<br/>pages and controls"] -->|opens pages| web["apps/web<br/>the website"]
  web -->|checks accounts, app searches, consent, chat setup, access and messages| server["apps/server<br/>back end"]
  server -->|returns group details, scan warnings, budgets, trial offers, tested plans and limits| web
  web -->|links to personal usage| chatgpt["ChatGPT"]
  web -.-> protocol["libs/protocol<br/>shared messages"]
```

### Business logic

- If a member had an assigned assistant when welcome began, OpenCrane checks that the
  assistant has a usable model before opening the welcome chat.
- If that assistant has no usable model, owners and admins can set one up, while members can
  check again later.
- If the result of a save is unknown, the website checks what happened to the original
  request.

<details>
<summary>Technical details</summary>

This package belongs to the browser app layer.
[apps/server](../server/README.md) handles its requests, sign-in and live updates.
[libs/protocol](../../libs/protocol/README.md) defines the messages they exchange.
Its [identifier check](../../libs/protocol/record/ids/README.md) helps Web reject
broken links and unusable references before sending a request.
The browser uses the website's own address for server connections.



Before opening the welcome conversation, OpenCrane checks that the assistant has a model.
Owners and admins can set one up and return to welcome. Members can check again
or message a colleague while they wait.
My tools groups Outlook under Microsoft 365 and lists each Odoo connection separately.
Each result shows its own permissions. A missing app opens an editable request.

</details>

## What it is responsible for

- Show sign-in, first-owner setup, invitation acceptance, the welcome survey and private persona review.
  If a session expires during acceptance, offer sign-in with a return link to the invitation.
- Show the installation's name and provide sign-out from desktop and phone menus.
- Offer Settings to owners and admins, including the organisation’s web domain list.
- Support assistant sessions and direct or group chats with colleagues.
  Keep new colleague messages on screen when an earlier history request finishes.
  Show only the history available after someone rejoins a group.
  Explain when model access was removed and suggest asking an admin.
- Let people open a draft after their identity and session list first load successfully.
  Show their personal assistant as soon as it is assigned, along with live and saved replies.
- Keep private personal replies only in page memory and clear them when access ends.
- Open recent and archived chats, load older messages and show saved action details.
- Open web addresses, email addresses, shared files and app pages from chat messages.
- Upload and preview files, explain refusals and show when files are ready to send.
  Offer Share when an assistant mentions a file it has not shared.
- Offer Reconnect when a personal OAuth account needs attention. Show tool approvals.
- Let people watch a personal or shared assistant's computer from a chat they can read.
- Show permitted memory facts and support personal saving, correction and forgetting.
- Show the organisation's tools, each member's access and their add-on requests.
  Owners and admins can add or decline requests. Members can connect
  their own keys or sign in to a personal tool account and choose which assistants may use it.
  Reload keeps the reviewed sign-in link, and a refused start lets the person start again. Each person can save Ask
  or Block for a tool in My tools. Approval prompts also offer a saved Allow when
  the organisation permits it.
- Let admins invite people with personal assistants, change roles and review removal.
  The review says removal cannot be undone.
- Give people editable ideas for a first message and a shortcut to their monthly budget.
- Let people browse their organisation’s apps, open permissions, connect and return to chat.
- Let admins search the official MCP Registry by name, check an address and review the tools.
- Let admins manage groups, assistants, model providers and tool servers.
- Let people link their own ChatGPT plan in Account and choose a model in private chat.
  The usage button beside their name shows plan limits or organisation spending.
  With a simulated provider they can test one private message. The website checks
  the result after the reply and lets them choose the plan if the server confirms it.
  If ChatGPT refuses a request or the reply is lost, check chat access and recover
  the text without sending again. Show the recovered draft while waiting for
  a new payment choice after a failed test.
  If the plan disconnects or the member signs in again, check chat access again and
  keep the draft for a new choice.
- Connect and test providers, choose the chat default and switch on member chats through Settings.
- Show read-only identity, membership, monthly budget and model use in Account.
  Show spending and history to admins.
- Keep unknown save results tied to their original reference while checking status.
- Support phones, keyboard navigation and clear messages when access changes.

Not built yet:

- Organisation Routines and personal Preferences pages.
- Account editing and the Invitations list.

## Processes it handles

1. **A person signs in.** Their company account identifies them.
   The first owner can claim a new installation. An invited person accepts
   their link with the account it was sent to. Sign-in and workspace links open
   the welcome survey or the step they last reached. After approval, people
   can contact a colleague while they wait for model setup. Finishing or skipping
   welcome opens the requested workspace page.
   The server checks access to tools and groups.
2. **A person chats.** They press Enter or Send to send their current text and watch the assistant's reply
   arrive.
   Stop requests an end to the reply; a spending stop explains the relevant limit.
   If the model reaches its response length limit, the page explains why the reply stopped.
   Colleague chats save human messages without starting assistant work.
3. **A person asks a shared assistant for work.** They review the audience, paying
   group and allowance from their own group-chat message. The server checks the
   reviewed request before starting a private session.
4. **A person uses files, memory or the desktop.** The website loads permitted data
   and shows its current state. A file scanned with an outdated virus list carries a
   warning and can still be sent. Refused uploads explain the reason and offer retry.
   Screenshot saves a picture to the chat. A reader can watch without seeing the name
   of the group that pays for the work. Losing chat access closes the viewer and clears
   the picture.
5. **An admin changes settings.** They review and save a change, then follow its
   recorded result. A lost reply triggers a status read before another action is offered.
6. **A person returns to a chat.** The website loads saved messages and catches up
   live updates. A failed read keeps messages already shown and offers another try;
   a missing chat reveals no private details.

## How to run or test it

From the repository root, with the server running:

```sh
npm run dev -w apps/web
nice -n 10 npm run build -w apps/web
nice -n 10 npm run typecheck -w apps/web
```

The development proxy connects to the server on port 8080.
Use the [dev stack](../../infra/dev-stack/README.md) for the full product.
[README.robot.md](README.robot.md#contract-and-verification) lists component and browser checks.

## Folders

- [Website startup, styles and pages](src/README.md)
- [State and store tests](state/README.md)
- [Features by domain](src/app/features/README.md)
- [Browser checks and test helpers](test/README.md)
- [Public files and app logos](public/README.md)

## Where to read more

- [Application index](../README.md)
- [README.robot.md](README.robot.md): routes, settings, folders, limits and tests.
- [apps/server](../server/README.md): sessions, permissions and saved changes.
- [Chat](src/app/features/conversations/workspace/README.md): conversations, files and assistant work.
- [People directory and membership](src/app/features/people/README.md)
- [Accepting invitations](src/app/features/people/invitations/README.md)
- [Shared assistants](src/app/features/people/shared-assistants/README.md)
- [Ownership](src/app/features/people/ownership/README.md)
- [Why desktop viewing checks access](../../docs/adr/0006-computer-disk-and-live-view.md).
- [Glossary](../../GLOSSARY.md): shared words.
