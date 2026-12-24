# Live view

This folder lets someone watch the assistant's [computer](../../../../../../../GLOSSARY.md#computer) from the chat workspace. The view is read-only. It shows the desktop without letting the person type, click or use the clipboard there.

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

[Chat](../../conversations/workspace/README.md) opens the viewer and handles screenshot saving.
The [capture state](../../../../../state/files/screenshots/README.md) tells both
the chat and the viewer when a retry is safe.
[Shared dialogs](../../../elements/dialogs/README.md) provide its window and focus behaviour.
[The server](../../../../../../server/README.md) forwards desktop images to current chat
participants with read access. Losing chat access closes the view within two seconds.

Browse [all website pages and shared controls](../../../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/computers/live-view/**/*.spec.ts'
```
