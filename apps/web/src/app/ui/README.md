# Shared controls

This folder supplies the menus, dialogs and visual details used across the website. It keeps common interactions consistent, including keyboard focus and layouts for phones.

## What it is responsible for

- Gives shared buttons a minimum 44 × 44 pixel touch target.
- Opens dialogs, keeps keyboard focus inside them and returns focus when they close.
- Provides side drawers, modal sheets and phone navigation menus. Arrow keys skip the controls
  inside a separate dialog, such as the usage details in a session menu.
- Explains what personal chat needs and offers actions based on the person’s role.
- Draws the brand mark, paper backgrounds, folded corners and completion effects.
- Shows loading animations and honours the browser's reduced-motion setting.

## Main files

| File | What it does |
| --- | --- |
| `addon-requests.*` | Show a member’s requests or the admin queue, and save requests and decisions. |
| `controls.css` | Sets the shared button touch target for dialogs and chat attachments. |
| `chat-setup.*` | Shows personal chat setup in the workspace and as a welcome step. |
| `overlay.ts`, `overlay.css`, `overlay-panel.html` | Manage shared dialog behaviour and layout. |
| `hinge-drawer.*`, `modal-sheet.*`, `navigation-menu.*` | Provide review drawers, sheets and menus. |
| `brand-mark.ts`, `paper.ts`, `shell.css` | Draw the brand and shared paper and page styles. |
| `flutter-loader.ts`, `grain-loader.ts` | Show assistant activity and loading placeholders. |
| [fold-loader](fold-loader/README.md) | Draw the folding-paper loading animation. |

## How it connects

[Chat](../chat/README.md), [Welcome](../features/agents/welcome/README.md),
[organisation navigation](../organisation/README.md),
[personal settings](../settings/README.md) and admin pages reuse these controls.
[Status messages](../shared-state/README.md) provide the words that explain progress.
The add-on request panel reads and saves requests for personal settings and
organisation integrations. App shortcuts can prefill the name and focus the task
description. They preserve an existing draft and leave sending to the member.
Other shared controls do not read or save product data.

```mermaid
flowchart LR
  controls[Shared button styles] --> composer[Chat attachments]
  controls --> dialogs[Dialogs]
  chat[Chat and settings] --> dialogs
  settings[Settings and integrations] --> requests[Add-on requests]
  requests --> server[Server]
```

Browse [all website pages and shared controls](../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/ui/*.spec.ts'
```
