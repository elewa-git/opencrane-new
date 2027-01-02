# Microsoft app logos

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Public files](../../README.md) › [App logos](../README.md) › Microsoft app logos

**Finding an app in My tools**

Open My tools → **Spot the Outlook or Teams logo** → Choose the app

A person who wants their email should be able to pick out Outlook from the other Microsoft
apps at a glance. This folder supplies the logos for Microsoft, OneDrive, Outlook,
SharePoint and Teams.

## What it is responsible for

Supply local icons for the [app catalogue](../../../state/tools/register/featured-apps.ts).
Keep the original colours and the filenames expected by existing links.

## Main files

- [Microsoft](microsoft.svg)
- [OneDrive](onedrive.svg)
- [Outlook](outlook.svg)
- [SharePoint](sharepoint.svg)
- [Teams](teams.svg)

See the [SVGL licence](../svgl-licence.txt) for these files.

## How it connects

The app catalogue names the icon it needs, and the logo component loads it from the
website's shared logo address.

The [Angular build](../../../angular.json) places these files directly in
`/app-logos/`. The [logo component](../../../src/app/features/tools/elements/app-logo.component.ts)
uses the same public address regardless of the source folder.

### Business logic

- The icons keep their original colours and the filenames that existing links expect.
- The SVGL licence covers these files.

## How to run or test it

Build from the repository root and check the first icon against the published copy.

```sh
nice -n 10 npm run build -w apps/web
cmp apps/web/public/app-logos/microsoft/microsoft.svg apps/web/dist/web/browser/app-logos/microsoft.svg
```
