# Public files

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Web](../README.md) › Public files

**Loading the website**

Build the website → **Serve icons, logos and paper texture** → Show the finished page

A browser needs some files before or beside the main application, such as the icon on its
tab. This folder supplies those icons, the app logos, the paper texture and a separate
document for drawing diagrams.

## What it is responsible for

- Supplies the tab icon through the website's opening HTML page.
- Loads the diagram library only inside a sandboxed document, then blocks network access.
- Keeps the chat texture at a stable public address.
- Makes these files available without a TypeScript import.

## Main files

| File | What it does |
| --- | --- |
| `mermaid-renderer.html`, `mermaid-renderer.js` | Load the diagram library, block network access and draw replies. |
| `favicon.svg`, `favicon.ico` | Show the OpenCrane mark in browser tabs, with an SVG icon and ICO fallback. |
| `apple-touch-icon.png` | Shows the OpenCrane mark when the site is saved to an Apple device's home screen. |
| [chat](chat/README.md) | Holds the rice-paper background image. |
| [App logos](app-logos/README.md) | Supplies local logos for featured apps and matching tools. |

## How it connects

The Angular build copies the folder into the website, where the opening page, shared styles
and chat diagrams load what they need.

[The Angular build settings](../angular.json) copy this folder into the built website.
[The opening page](../src/index.html) offers the SVG and ICO files for browser tabs and
the PNG file for Apple home screens. [Shared website styles](../src/styles.css) load the chat image.
These are public assets, so they contain no private chat data or credentials.

The [website guide](../README.md) covers development and production builds.

### Business logic

- Diagrams are drawn in a sandboxed document that blocks network access once its library has
  loaded.
- Everything here is public, so the folder contains no private chat data or credentials.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run build -w apps/web
```
