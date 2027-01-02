# App logos

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Public files](../README.md) › App logos

**Finding an app in My tools**

Open My tools → **Recognise an app by its logo** → Choose the app

People scanning a list of tools often spot a familiar logo before they read its name. These
local copies let the website show each mark without contacting a third party.

## What it is responsible for

Supply local SVG files and keep the original copyright and licence notices
with them. The website can show a logo without contacting a third party.

## Main files

The build collects icons from [Google](google/README.md), [Microsoft](microsoft/README.md),
[Odoo](odoo/README.md) and [collaboration tools](collaboration/README.md).
All three licence and copyright notices stay beside this guide.

- [Odoo](https://github.com/odoo/odoo/tree/fc8fcfdbcbb29485f7f85cf0e62ca074e96a4f9b/addons)
  supplies the application icon from `web/static/img/odoo-icon.svg`. The Sales
  and Accounting icons come from `static/description/icon.svg` in `sale` and
  `account`. See the [copyright notice](odoo-copyright.txt) and
  [licence](odoo-licence.txt).
- The other marks come from [SVGL](https://github.com/pheralb/svgl/tree/69f2cee92685f6e933ac7b1d9c9ba81c56568ca2/static/library)
  under its [MIT licence](svgl-licence.txt). The light-background GitHub
  icon is called `github_light.svg` there. Outlook, Teams, OneDrive and SharePoint
  have a `microsoft-` prefix in that library.

## How it connects

The app catalogue matches a recognised name to a file, and the logo component displays it.

The [app catalogue](../../state/tools/register/featured-apps.ts) maps a recognised
name to a filename. The logo component shows the first letter when there is
no match. The [build](../../angular.json) publishes each icon once at
`/app-logos/<name>.svg`. A new source folder also needs an entry in the build
to keep the existing public addresses. Keep every filename unique across folders.

### Business logic

- An app with no matching logo shows its first letter.
- Each trade mark belongs to its owner, and the original copyright and licence notices stay
  with the files.
- Filenames must be unique across folders because every icon is published under one shared
  address.

<details>
<summary>Technical details</summary>

The [My tools logo component](../../src/app/features/tools/elements/app-logo.component.ts) uses these marks to
help people recognise apps. Each trade mark belongs to its owner.

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run build -w apps/web
```
