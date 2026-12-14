# Personal settings

## What this is

This folder shows a person's Account page, My tools and settings menu. People
can check their signed-in name, monthly budget and model use, and continue their welcome survey. The Assistant
page links to saved persona review.

When the operator has enabled sign-in, people can link or disconnect their own
ChatGPT subscription here. The organisation still pays for chats. People can see
how much of each reported plan limit remains, when it resets in their time zone
and whether manual resets are available. OpenCrane does not read the local Codex
app. People can open ChatGPT to check their usage if a reading is missing.

## Where it fits

These pages are part of the website. They read identity and progress from the
server, receive their own budget updates, and show the apps the organisation has added.
People can search by name, connect an account, choose which assistants may use it, save Ask
or Block for a tool, read an Allow saved in chat, and request an add-on.

```mermaid
flowchart LR
  web["apps/web<br/>personal screens"] -->|opens| settings["settings<br/>account and menu"]
  settings -->|reads identity, budgets and plan limits, and manages tool choices and consent| server["apps/server<br/>account and tools"]
  settings -->|opens usage for a linked account| chatgpt["ChatGPT"]
  settings -->|links to| welcome["welcome<br/>survey and persona"]
  settings -.->|uses| ui["ui<br/>shared controls"]
```

## What it is responsible for

- Show the signed-in name and monthly budget as read-only.
- Show only the member’s model use, with live amounts and the next reset date.
- Distinguish an expired session, a failed read and a missing name.
- Check survey progress before offering its continuation link.
- Show desktop navigation and a phone menu for personal settings.
- Link Assistant to saved persona review.
- Save a personal key only after the reviewed server verifies its account, then choose it for use.
- Recognise apps by their logos and search for familiar names such as Office 365,
  Odoo, Outlook and Gmail. A shortcut
  shows the matching apps or opens a request that the person can edit before sending.
- Show each tool and whether the person can use it, needs to connect an account
  or needs an owner or admin to grant access or finish setup.
- Let the person choose which assistants may use their selected key and keep confirmed
  choices usable while the profile list is catching up.
- Ask for an add-on and show whether it was added or declined, with the reason.
- Review the effects before revoking a saved personal connection.
- Show saved tool choices and let Ask or Block replace them within the organisation's rules.
- Account editing and preferences are not available yet.

## Processes it handles

1. **Account.** The page reads the current session and shows the name it returned.
   It checks welcome progress before offering the survey link. Its budget card shows
   the assigned monthly limit, the person’s own use and the estimated amount
   left in euros. The bar updates as charges arrive. Providers set separate
   usage limits.
2. **Navigation.** The shell keeps Account, Preferences, Assistant and My tools
   in one menu. Assistant offers a link to the separate persona review screen.
3. **Find an app.** My tools searches the list by name. Open Tool permissions
   to see the choices for one app. If the organisation has yet to add the app,
   use Request an add-on to tell an owner or admin what you need.
4. **Connections.** A link in chat opens the matching app first. Connect offers the
   sign-in method for that app. The person can check the sign-in destination
   and exact permissions before continuing. A successful return shows Connected. Cancelling
   connects nothing, and reloading checks the original attempt.
   Other servers use a personal key. My tools checks the
   account before saving the key. The person then selects the key and chooses
   which assistants may use it. Their own assistant is allowed by default.
   After sign-in or key selection, Return to chat takes them back to the conversation
   when it is still available. They decide when to send the request.
   My tools also opens saved connections for review and revoke. The review
   names the tool and profile. If a reply is lost, a return visit can check
   the original request.

## How to run or test it

From the repository root, run `nice -n 10 npm test -w apps/web -- --watch=false --include='**/account-screen.spec.ts'`
for the account screen test.

## Where to read more

- [Website pages](../README.md)
- [README.robot.md](README.robot.md) names the page files and current limits.
- [Welcome](../welcome/README.md) explains the survey and persona review.
