# Shared workspace styles

Use the same keyboard focus, account picture and session marks throughout a workspace.

## What it is responsible for

Keep repeated styles local to the workspace. Each component imports only the rules it uses.

## Main files

- [Controls](controls.css) show keyboard focus and button presses.
- [Avatars](avatar.css) align initials with the assistant icon.
- [State marks](state-mark.css) distinguish working, finished and failed turns.

## How it connects

The [workspace](../workspace.component.css) and [navigation](../navigation/README.md),
[header](../header/README.md) and [panel](../panel/content/README.md) share these rules. Each component still chooses its own layout.

## How to run or test it

Check focus, menu layout and status icons in Chromium from the repository root.

```sh
nice -n 10 npm run visual:f5-workspace
```
