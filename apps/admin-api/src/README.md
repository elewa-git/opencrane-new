# Admin API entry points

Find the code that accepts permission requests on behalf of an organisation.

## What it is responsible for

Open and close HTTP listeners independently of Web Server and the agent connections.

## Main files

[main.ts](main.ts) connects to the event store and projections and handles shutdown.
[settings.ts](settings.ts) checks the organisation, silo, listener address, port and recovery setting.
The [permission setter](permission-setter/README.md) serves settings for models,
tools and websites.

## How it connects

The process uses the installed organisation and sign-in settings.
[Admin](../../../libs/admin/README.md) owns the checks and commands.

## How to run or test it

Run `nice -n 10 npx vitest run apps/admin-api/test` at the repository root.
