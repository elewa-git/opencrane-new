# Google app logos

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Public files](../../README.md) › [App logos](../README.md) › Google app logos

**Finding an app in My tools**

Open My tools → **Spot the Gmail or Drive logo** → Choose the app

Google's apps have similar names, so a familiar mark helps someone tell Gmail from Google
Calendar. This folder supplies the logos for Google, Drive, Gmail and Google Calendar.

## What it is responsible for

Supply local icons for the [app catalogue](../../../state/tools/register/featured-apps.ts).
Keep the original colours and the filenames expected by existing links.

## Main files

- [Google](google.svg)
- [Drive](drive.svg)
- [Gmail](gmail.svg)
- [Google Calendar](google-calendar.svg)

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
cmp apps/web/public/app-logos/google/google.svg apps/web/dist/web/browser/app-logos/google.svg
```
