# Connection notice in chat

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Tools](../../README.md) › [Personal connections](../README.md) › Connection notice in chat

**Chatting with an assistant that needs your account**

Select an assistant in chat → **See which accounts are missing** → Open the app in My tools

An assistant may need a member's own account before it can use a certain app. This notice
appears in chat and lists the connections still missing. The member can go straight to the
right app while their conversation and draft stay in place.

## What it is responsible for

Open the relevant app in My tools without losing the current conversation or a draft.

## Main files

The [notice component](personal-connection-notice.component.ts) lists the missing
connections in the [notice template](personal-connection-notice.component.html).

## How it connects

The notice store checks the assistant currently selected, and My tools opens the app the
member picks.

The [notice store](../../../../../../state/tools/personal/personal-connection-notice.store.ts) checks
the current selection and clears private names when the member leaves. [My
tools](../my-tools.component.ts) opens the selected app.

### Business logic

```mermaid
flowchart TD
  decision{"Is a needed account missing?"} -->|Yes| yesPath["The notice links to the app"]
  decision -->|No| noPath["No missing connection is listed"]
```

- Private names are cleared when the member leaves the chat.

## How to run or test it

Run the [notice tests](personal-connection-notice.component.spec.ts) with the [personal
tools suite](../README.md#how-to-run-or-test-it).
