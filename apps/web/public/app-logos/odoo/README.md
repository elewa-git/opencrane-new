# Odoo app logos

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Public files](../../README.md) › [App logos](../README.md) › Odoo app logos

**Finding an app in My tools**

Open My tools → **Spot the right Odoo logo** → Choose the app

Odoo Accounting and Odoo Sales serve different jobs, so each has its own mark in the tools
list. This folder supplies both, along with the main Odoo logo.

## What it is responsible for

Supply local icons for the [app catalogue](../../../state/tools/register/featured-apps.ts).
Keep the original colours and the filenames expected by existing links.

## Main files

- [Odoo](odoo.svg)
- [Odoo Accounting](odoo-accounting.svg)
- [Odoo Sales](odoo-sales.svg)

See the [Odoo licence](../odoo-licence.txt) and [copyright notice](../odoo-copyright.txt) for these files.

## How it connects

The app catalogue names the icon it needs, and the logo component loads it from the
website's shared logo address.

The [Angular build](../../../angular.json) places these files directly in
`/app-logos/`. The [logo component](../../../src/app/features/tools/elements/app-logo.component.ts)
uses the same public address regardless of the source folder.

### Business logic

- The icons keep their original colours and the filenames that existing links expect.
- Odoo's own licence and copyright notice cover these files.

## How to run or test it

Build from the repository root and check the first icon against the published copy.

```sh
nice -n 10 npm run build -w apps/web
cmp apps/web/public/app-logos/odoo/odoo.svg apps/web/dist/web/browser/app-logos/odoo.svg
```
