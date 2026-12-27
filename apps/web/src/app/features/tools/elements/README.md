# Shared tool controls

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Tools](../README.md) › Shared tool controls

**Making an app available to assistants**

Notice a tool is missing → **Request it by name** → An administrator reviews the request

People setting up an app need to know which step they are on, and members may need a tool
their organisation does not offer yet. These shared parts show setup progress, explain a
loss of access and let members request a missing tool.

## What it is responsible for

- Display the current setup step without promising that other steps succeeded.
- Show a refusal after a screen discards protected details.
- Show a bundled logo or the first letter of an unrecognised app name.
- Keep a request draft open when an app shortcut fills in the name.

## Main files

[Setup steps](steps/add-flow-steps.component.ts) show where the administrator is
in the process. [Access message](integrations-access-lost.component.ts)
explains when access ends. [Add-on requests](requests/addon-requests.component.ts)
shows a member's own list or the administrator's queue.
The [app logo](app-logo.component.ts) uses the same
[name matching](../../../../../state/tools/register/featured-apps.ts) for shortcuts
and results. Only [local images](../../../../../public/app-logos/README.md)
can appear beside the name.

## How it connects

The register and My tools share the request form, and Server checks access before returning
or saving a request.

The [register](../integrations/README.md) and
[My tools](../personal/README.md) share the request form.
The [request store](../../../../../state/tools/register/requests/addon-requests.store.ts)
keeps each draft with its panel and clears private details on refusal.
[Server](../../../../../../server/src/integrations/README.md) checks the
person's access before returning or saving a request.

### Business logic

- Showing a setup step makes no promise that other steps succeeded.
- Choosing an app shortcut fills in the name and leaves the draft open.
- A refusal clears private details before the access message appears.

## How to run or test it

Run the [request tests](requests/addon-requests.component.spec.ts) and
[step tests](steps/add-flow-steps.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/elements/**/*.spec.ts'
```
