# Shared workspace styles

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Assistant workspace](../README.md) › Shared workspace styles

**Working with an assistant**

Open the workspace → **See focus and status marks** → Read the reply

Someone moving through a chat by keyboard needs to see which button is selected. These
shared styles keep that focus mark, the account initials and the signs for working, finished
and failed turns the same across the workspace.

## What it is responsible for

Keep repeated styles local to the workspace. Each component imports only the rules it uses.

## Main files

- [Controls](controls.css) show keyboard focus and button presses.
- [Avatars](avatar.css) align initials with the assistant icon.
- [State marks](state-mark.css) distinguish working, finished and failed turns.

## How it connects

The workspace, navigation, header and side panel each import the rules they need and still
choose their own layout.

The [workspace](../workspace.component.css) and [navigation](../navigation/README.md),
[header](../header/README.md) and [panel](../panel/content/README.md) share these rules. Each component still chooses its own layout.

## How to run or test it

Check focus, menu layout and status icons in Chromium from the repository root.

```sh
nice -n 10 npm run visual:f5-workspace
```
