# Live view

This folder lets someone watch the assistant's [computer](../../../../../../../GLOSSARY.md#computer) from the chat workspace. The view is read-only. It shows the desktop without letting the person type, click or use the clipboard there.

## What it is responsible for

- Asks the server to check chat access before opening the desktop connection.
- Shows connecting, viewing, disconnected and access-changed states.
- Clears the picture when permission expires or the session closes.
- Offers fit-to-window and actual-size views, plus a screenshot action saved through chat.
- Closes on Escape and returns keyboard focus to the opening control.

## Main files

| File | What it does |
| --- | --- |
| `live-view.component.ts`, `live-view.component.html`, `live-view.component.css` | Open the viewing dialog and show connection and screenshot status. |
| [Lease channel](../../../../../state/computers/live-view/README.md) | Checks short-lived viewing permission notices alongside desktop images. |
| `viewer.ts`, `novnc.d.ts` | Load noVNC, the desktop display library, and describe its browser interface. |

## How it connects

[Chat](../../../chat/README.md) opens the viewer and handles screenshot saving.
[Shared dialogs](../../../ui/README.md) provide its window and focus behaviour.
[The server](../../../../../../server/README.md) forwards desktop images to current chat
participants with read access. Losing chat access closes the view within two seconds.

Browse [all website pages and shared controls](../../../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/computers/live-view/*.spec.ts'
```
