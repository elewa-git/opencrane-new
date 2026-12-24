# Brand and paper effects

The website uses the same mark, card corners and paper backgrounds
on the account pages, in conversations and in organisation settings.

## What it is responsible for

Size the mark and apply decorative classes. Draw a crease for a step
that has just finished. Leave previously completed steps still.

## Main files

The [brand mark](brand-mark.component.ts) draws an inline icon.
The [paper directives](paper.ts) decorate the host chosen by each page.

## How it connects

The [page styles](../../../styles.css) define the effects.
[Dialogs](../dialogs/README.md) and [connection facts](../integrations/README.md)
choose where a folded corner helps distinguish a card.

## How to run or test it

Run the [crease check](paper.spec.ts) from the repository root.
It compares a restored completion with a new one.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/paper.spec.ts'
```
