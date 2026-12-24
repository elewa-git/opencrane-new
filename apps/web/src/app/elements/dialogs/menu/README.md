# Navigation on small screens

The menu puts page links within reach on a phone. It also lets a member
use the arrow keys to move between links.

## What it is responsible for

Move through links in the current menu only. Leave controls in a nested
dialog alone. Let the host decide which links the member can use.

## Main files

The [menu component](navigation-menu.component.ts) handles keyboard events.
The [template](navigation-menu.component.html) holds the links and
the [styles](navigation-menu.component.css) set their size and spacing.

## How it connects

The [organisation shell](../../../features/organisation/shell/README.md)
and [workspace](../../../features/conversations/workspace/README.md)
supply the page links. The [dialog overlay](../overlay/README.md) returns
focus when the menu closes.

## How to run or test it

Run the [workspace navigation checks](../../../features/conversations/workspace/panel/navigation.spec.ts)
from the repository root. Check the arrow keys and closing the menu.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/navigation.spec.ts'
```
