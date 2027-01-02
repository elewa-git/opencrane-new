# Personal settings

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › Personal settings

**Managing personal settings**

Sign in to OpenCrane → **Check account and budget** → Connect personal tools

## What this is

Someone who has just joined needs to know which groups they belong to, how much they can
spend and whether they have an assistant. The Account page gathers those details and offers
the next welcome step. Its menu also leads to the apps the person can connect.

## Where it fits

Members open these pages from the website menu, then use what they find to finish setup,
choose a payment source for private chat or fix a tool permission.

```mermaid
flowchart LR
  web["apps/web<br/>personal screens"] -->|opens| settings["settings<br/>account and menu"]
  settings -->|opens| state["Account stores"]
  state -->|reads account, budget and plan limits| server["apps/server<br/>account and tools"]
  settings -->|opens| personal["My tools and saved connections"]
  personal -->|checks the account and saves permissions| server
  settings -->|opens usage for a linked account| chatgpt["ChatGPT"]
  settings -->|links to| welcome["welcome<br/>survey and persona"]
  settings -.->|uses| ui["ui<br/>shared controls"]
```

### Business logic

- The organisation pays by default. When the operator has enabled sign-in, a member can link
  their own ChatGPT subscription and choose a model that uses it in private chat, if the
  plan is available there.
- The monthly budget appears in euros and updates as charges arrive, while providers set
  their own separate limits.
- Private details disappear when access ends, and a failed read offers a retry.
- My tools stays available to people who never requested an assistant. They can find an app,
  ask for one or change a saved permission.
- Sign-in details are read-only, and account editing and preferences are not available yet.

<details>
<summary>Technical details</summary>

This folder shows a person's Account page and settings menu. People
can check their signed-in name and email, see their organisation role and groups,
and find out whether they have a personal assistant. Account shows their monthly budget,
model use and the next available welcome step.

When the operator has enabled sign-in, people can link or disconnect their own
ChatGPT subscription here. The organisation pays by default. When their plan is
available in private chat, people can choose a model that uses it before sending.
The usage button next to their name shows the figures for their choice. They can see how much of
each reported plan limit remains, when it resets in their time zone and whether
manual resets are available. OpenCrane does not read the local Codex
app. People can open ChatGPT to check their usage if a reading is missing.

The [Account page](profile/account-screen.component.ts) opens a [store for each visit](../../../../state/account/README.md).
It checks the signed-in identity before opening the [budget and ChatGPT controls](elements/README.md).
The menu links to the apps the organisation has added.
People can search by name, connect an account, choose which assistants may use it, save Ask
or Block for a tool, read an Allow saved in chat, and request an add-on.
[Personal connections](../tools/personal/README.md) provide the
forms for sign-in, keys, assistant choices and tool permissions.

</details>

## What it is responsible for

- Show the organisation, role, groups and group sources alongside read-only sign-in details.
- Show the member’s model use, with live amounts and the next reset date.
- Clear personal details when access ends. Offer a retry when the read fails.
- Show the assistant assignment and offer the available survey or persona step.
- Show desktop navigation and a phone menu for personal settings.
- Link Assistant to saved persona review.
- Open My tools to find an app and review saved connections and permissions.
- Account editing and preferences are not available yet.

## Processes it handles

1. **Account.** A member sees the details supplied by their identity provider and
   where their group memberships came from. While groups update, the rest of Account stays available.
   If a welcome step is available, Account links to it.
   My tools remains available when no personal assistant was requested. The budget card shows
   the member’s limit and use in euros and updates as charges arrive. Providers set separate limits.
2. **Navigation.** The shell keeps Account, Preferences, Assistant and My tools
   in one menu. Assistant offers a link to the separate persona review screen.
3. **My tools.** The menu opens the [personal tools page](../tools/personal/README.md).
   A member can find an app, ask for one or check a saved connection. A link from chat
   opens the matching app first.

## How to run or test it

From the repository root, run `nice -n 10 npm test -w apps/web -- --watch=false --include='**/account-screen.component.spec.ts'`
for the account screen test.

## Where to read more

- [Website pages](../../README.md)
- [Page and connection contracts](README.robot.md) name the page files and current limits.
- [Welcome survey](../agents/welcome/README.md) explains how to resume setup.
- [Persona review](../agents/welcome/README.md) explains how to check and approve the saved text.
