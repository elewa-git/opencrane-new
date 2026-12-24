# Status messages and loading indicators

Show people when work is in progress, when a change is saved and when its
outcome is uncertain. Explain the result in words so colour is never the only clue.

## What it is responsible for

Show a saved check time, schedule or change reference when the caller supplies one.
Offer Check status for an unknown result. Offer Try again only when the caller
knows that repeating a failed action is safe. Announce updates when requested.
Keep loading indicators decorative and respect the browser’s reduced motion setting.

## Main files

[Status message](shared-state.component.ts) pairs each result with its symbol and
actions. The [example page](../../features/organisation/states/README.md) at `/org/states` shows
messages and animations outside the normal menus.

[Loading indicators](loaders/README.md) are decorative.
[Flutter](loaders/flutter-loader.component.ts) and [grain](loaders/grain-loader.component.ts) show
activity while work starts. The [folding indicator](loaders/fold-loader.component.ts)
animates three coloured paper wings around a triangle. Its
[styles](loaders/fold-loader.component.css) show a still fold for reduced motion.

## How it connects

[Chat](../../features/conversations/workspace/README.md) supplies text while waiting for a reply.
[Integrations](../../features/tools/integrations/README.md) and
[Spending](../../features/models/spending/README.md) supply results and handle actions.
The [presentation states](../../../../state/presentation.ts) give stores and the
component the same names for each outcome. These controls make no server requests.

## How to run or test it

From the repository root, run the [message](shared-state.component.spec.ts)
and [page](call-site.spec.ts) checks.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='app/elements/status/*.spec.ts'
```
