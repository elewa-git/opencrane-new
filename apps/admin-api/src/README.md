# Admin API entry points

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Admin API](../README.md) › Admin API entry points

**Managing an organisation's permissions**

Install the organisation and sign-in settings → **Start the permission service** → View or change a permission

Owners and administrators decide which models, tools and websites people and assistants may
use. This code starts a separate service that receives requests to view or change those
permissions, and closes it at shutdown. The service can run while Web Server is offline,
although the live web app still uses Web Server.

## What it is responsible for

Open and close HTTP listeners independently of Web Server and the agent connections.

## Main files

[main.ts](main.ts) connects to the event store and projections and handles shutdown.
[settings.ts](settings.ts) checks the organisation, silo, listener address, port and recovery setting.
The [permission setter](permission-setter/README.md) serves settings for models,
tools and websites.

## How it connects

The Admin API process uses the installed organisation and sign-in settings, then passes each
request to Admin, which owns the checks and commands.

The process uses the installed organisation and sign-in settings.
[Admin](../../../libs/admin/README.md) owns the checks and commands.

### Business logic

- Startup checks the organisation, its silo, the listening address, the port and the
  recovery setting.

## How to run or test it

Run `nice -n 10 npx vitest run apps/admin-api/test` at the repository root.
