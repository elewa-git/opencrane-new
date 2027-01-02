# docs/design/motion/fold-loader

[OpenCrane](../../../../README.md) › [Docs](../../../) › [Design](../../README.md) › [Motion](../) › Fold loader

**Waiting for a screen to load**

Open a screen that needs time → **See the folding-paper animation** → Continue when the content appears

A blank screen can leave people wondering whether anything is happening. OpenCrane shows
folding paper while they wait, and this folder keeps the reference animation with its test
record. It helps designers and builders check that the website still matches the intended
movement.

The web team captures the current folding and writing views and compares them with this
reference.

This folder holds the folding-paper loading animation used by the website.
The animation code is in [apps/web](../../../../apps/web/src/app/elements/status/loaders/fold-loader.component.ts).
The `fold-loop.webp` file shows the animation.
Run `npm run visual:fold-loader` to capture the current folding and writing views.
See [the full test record](README.robot.md) for details.
