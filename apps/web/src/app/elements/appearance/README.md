# Brand and paper effects

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Shared controls](../README.md) › Brand and paper effects

**Following progress on a page**

Finish a setup step → **See the card crease** → Continue to the next step

A small visual change can help someone notice that a step has just finished. This folder
draws that paper crease and supplies the brand mark, card corners and backgrounds. Account
pages, conversations and organisation settings all share them.

## What it is responsible for

Size the mark and apply decorative classes. Draw a crease for a step
that has just finished. Leave previously completed steps still.

## Main files

The [brand mark](brand-mark.component.ts) draws an inline icon.
The [paper directives](paper.ts) decorate the host chosen by each page.

## How it connects

Each page chooses where to apply the effects, and dialogs and connection facts use a folded
corner to distinguish a card.

The [page styles](../../../styles.css) define the effects.
[Dialogs](../dialogs/README.md) and [connection facts](../integrations/README.md)
choose where a folded corner helps distinguish a card.

### Business logic

```mermaid
flowchart TD
  decision{"Has the step just finished?"} -->|Yes| yesPath["Draw the crease"]
  decision -->|No| noPath["Keep the card still"]
```

- A newly finished step shows a crease, while steps completed earlier stay still.

## How to run or test it

Run the [crease check](paper.spec.ts) from the repository root.
It compares a restored completion with a new one.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/paper.spec.ts'
```
