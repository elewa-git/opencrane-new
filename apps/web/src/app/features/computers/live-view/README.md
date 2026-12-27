# Live view

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Computers](../README.md) › Live view

**Watching an assistant work**

Choose to watch → **See the live desktop** → Save a screenshot

A person waiting for an assistant to finish a task can watch its desktop as the work
happens. The view opens from chat and shows the screen at full size or fitted to the window.
Typing, clicking and clipboard use are unavailable there.

## What it is responsible for

- Asks the viewing store to open the desktop when the person chooses to watch.
- Shows connecting, viewing, disconnected and access-changed states.
- Hides the picture when permission expires.
- Offers fit-to-window and actual-size views, plus a screenshot action saved through chat.
- Closes on Escape and returns keyboard focus to the opening control.

## Main files

| File | What it does |
| --- | --- |
| `live-view.component.ts`, `live-view.component.html`, `live-view.component.css` | Open the viewing dialog and show connection and screenshot status. |
| [Viewing store](../../../../../state/computers/live-view/README.md) | Checks the ticket, opens the socket and manages permission to show images. |
| [Desktop viewer](viewer/README.md) | Load noVNC, the desktop display library, and describe its browser interface. |

## How it connects

Chat opens this viewer for current participants with read access and handles any screenshot
they ask to save.

[Chat](../../conversations/workspace/README.md) opens the viewer and handles screenshot saving.
The [capture state](../../../../../state/files/screenshots/README.md) tells both
the chat and the viewer when a retry is safe.
[Shared dialogs](../../../elements/dialogs/README.md) provide its window and focus behaviour.
[The server](../../../../../../server/README.md) forwards desktop images to current chat
participants with read access. Losing chat access closes the view within two seconds.

Browse [all website pages and shared controls](../../../README.md).

### Business logic

```mermaid
flowchart TD
  decision{"Does the person still have access?"} -->|Yes| yesPath["Keep showing the desktop"]
  decision -->|No| noPath["Hide and close the view"]
```

- The view shows the whole desktop, so private information open there may be visible.
- The picture disappears when permission expires, and losing chat access closes the view
  within two seconds.
- Connecting, viewing, disconnected and access-changed states each tell the person what is
  happening.
- A screenshot can be retried only when the saved capture state shows that it is safe.

<details>
<summary>Technical details</summary>

This folder lets someone watch the assistant's [computer](../../../../../../../GLOSSARY.md#computer) from the chat workspace. The view is read-only. It shows the desktop without letting the person type, click or use the clipboard there.

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/computers/live-view/**/*.spec.ts'
```
