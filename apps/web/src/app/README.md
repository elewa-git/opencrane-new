# Website pages

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website startup and styles](../README.md) › Website pages

**Using OpenCrane in a browser**

Open a link or go back → **Check setup and choose the page** → Use chat or settings

A person may arrive to sign in, finish the welcome survey or return to a conversation. This
folder picks the right page for the address they opened. It also places personal and
organisation settings inside their shared menus.

## What it is responsible for

- Opens sign-in, first-owner setup and the welcome survey.
- Keeps colleague messages available while a member waits for a model after approval.
- Chooses assistant chat, colleague chat and conversation lists.
- Places admin pages inside the organisation menu.
- Shows a clear message for missing or unfinished pages.

## Main files

| File | What it does |
| --- | --- |
| [Application root](app.component.ts) | Replace the current page when the person follows a link or uses the browser's Back button. |
| [Root template](app.component.html) and [style](app.component.css) | Show one page at a time without adding another box to the layout. |
| [Page selection](navigation/README.md) | Check setup for the current address and stop that check when the person leaves. |
| [Page template](navigation/app-page.component.html) and [styles](navigation/app-page.component.css) | Display the requested screen with its menu and page layout. |
| [Application settings](app.config.ts) | Set up Angular, the framework that draws and updates the website. |

## How it connects

The website's startup code opens this part of the app. Choosing a page does not grant
access, because the Server makes its own access checks when the pages send requests.

[The website entry point](../main.ts) starts this part of the app.
[Navigation](../../state/navigation/README.md) closes the previous page on
a history change and checks setup before opening a workspace address.
The [server](../../../server/README.md) checks access on each request.
Use the [package guide](../../README.md#folders) for the website as a whole.

| Journey | Pages and supporting code |
| --- | --- |
| Join a workspace | [Claim ownership](features/identity/claim/README.md), [sign in](features/identity/sign-in/README.md), [entry](../../state/onboarding/README.md), [survey, persona review and welcome chat](features/agents/welcome/README.md) |
| Work with an assistant | [Chat](features/conversations/workspace/README.md), [live view](features/computers/live-view/README.md), [memory](features/memory/README.md) |
| Change an account or organisation | [Personal settings](features/account/README.md), [My tools](features/tools/personal/README.md), [organisation](features/organisation/README.md), [people](features/people/README.md), [ownership](features/people/ownership/README.md), [change history](features/record/history/README.md) |
| Choose a model or manage costs | [Models](features/models/providers/README.md), [spending](features/models/spending/README.md) |
| Add and manage tools | [Integrations](features/tools/integrations/README.md), [tool installation](features/tools/installation/README.md), [tool policy](features/tools/policy/README.md) |
| Reuse page behaviour | [Core services](core/README.md), [controls and styles](elements/README.md), [dialogs](elements/dialogs/README.md), [status messages](elements/status/README.md) |

[Website startup](../README.md) explains how Angular loads the first page.

### Business logic

- Setup is checked before a workspace address opens, and the check stops if the person
  leaves.
- A member waiting for a model after approval can still use colleague messages.
- Missing or unfinished pages show a clear message.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include=src/app/navigation/app-navigation.spec.ts
nice -n 10 npm run build -w apps/web
```
