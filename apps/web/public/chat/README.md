# Chat images

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Public files](../README.md) › Chat images

**Displaying a website page**

Load the shared styles → **Fetch the rice-paper image** → Repeat it behind the page

Chat and other pages share a paper look, which comes from one repeating image. This folder
holds that rice-paper texture at an address that stays the same between builds.

## What it is responsible for

- Supplies one background image at a stable browser address.
- Lets shared styles repeat the texture across a page.
- Keeps the image separate from the code that draws conversations.

## Main files

| File | What it does |
| --- | --- |
| `rice-paper.jpg` | Provides the repeating paper texture. |

## How it connects

Shared website styles request the image and repeat it as a background, so the chat code
never imports it directly.

The [public folder](../README.md) is copied into the website build.
[Shared website styles](../../src/styles.css) load `/chat/rice-paper.jpg` and repeat
it as a background. The browser requests the image when those styles apply;
[chat code](../../src/app/features/conversations/workspace/README.md) does not import it directly.
The folder contains no uploaded files, screenshots or conversation data.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run build -w apps/web
```
