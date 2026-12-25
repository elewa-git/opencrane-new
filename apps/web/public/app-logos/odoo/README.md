# Odoo app logos

Show Odoo, Odoo Accounting and Odoo Sales in My tools.

## What it is responsible for

Supply local icons for the [app catalogue](../../../state/tools/register/featured-apps.ts).
Keep the original colours and the filenames expected by existing links.

## Main files

- [Odoo](odoo.svg)
- [Odoo Accounting](odoo-accounting.svg)
- [Odoo Sales](odoo-sales.svg)

See the [Odoo licence](../odoo-licence.txt) and [copyright notice](../odoo-copyright.txt) for these files.

## How it connects

The [Angular build](../../../angular.json) places these files directly in
`/app-logos/`. The [logo component](../../../src/app/features/tools/elements/app-logo.component.ts)
uses the same public address regardless of the source folder.

## How to run or test it

Build from the repository root and check the first icon against the published copy.

```sh
nice -n 10 npm run build -w apps/web
cmp apps/web/public/app-logos/odoo/odoo.svg apps/web/dist/web/browser/app-logos/odoo.svg
```
