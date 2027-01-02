# Local Odoo test setup

[OpenCrane](../../README.md) › [Infrastructure](../README.md) › Local Odoo test setup

**Testing access to business records**

Create made-up sales orders → **Sign in as reader or writer** → Confirm which changes are allowed

## What this is

A person who may read a sales order should not automatically be able to change it. This
setup runs a local copy of Odoo, a business program for sales, stock and accounts, filled
with invented orders. Developers can test each account's rights without touching real
company data.

## Where it fits

Local checks sign in to Odoo directly as a reader and a writer, then confirm what each
account can do.

This is a fixture, a ready-made test setup with fake data, in the infrastructure
layer. It has its own database and runs separately from the development stack.
The checks call Odoo directly to verify each test account’s rights. Starting
this fixture does not install an MCP server or publish an app in OpenCrane.

```mermaid
flowchart LR
  infra["infra<br/>infrastructure"] --> fixture["infra/odoo<br/>fake business records"]
  infra --> stack["infra/dev-stack<br/>local OpenCrane"]
  fixture -->|runs| odoo["Odoo Community<br/>business software"]
  fixture -->|runs| database["PostgreSQL<br/>separate database"]
  checks["Local access checks"] -->|sign in as reader or writer| odoo
```

### Business logic

```mermaid
flowchart TD
  decision{"May this account make changes?"} -->|Yes| yesPath["Save and name the writer"]
  decision -->|No| noPath["Leave the record alone"]
```

- Refused changes must leave the record as it was, and allowed changes must name the writer.
- Resetting deletes the database and files, recreates the fake orders and issues new keys.
  Stopping and starting keeps the data.
- Starting this copy does not connect Odoo to OpenCrane or publish an app there.

## What it is responsible for

- Runs Odoo and its separate PostgreSQL database in containers.
- Creates fake sales orders and ordinary writer and reader test accounts.
- Checks that Odoo allows or refuses changes for the right account.
- Keeps the service available only on this machine.
- Checks that other packages do not depend on these test images.

## Processes it handles

1. **A developer starts the fixture.** The scripts build the images, create the
   database and add fake orders. Odoo becomes available at `http://127.0.0.1:18069`.
2. **A developer checks access.** Checks sign in as the writer and reader and confirm
   that refused changes leave records alone. Allowed changes identify the writer.
3. **A developer resets the fixture.** Reset removes its database and files, recreates
   the fake orders and issues new API keys for the test accounts. Stop and start keep data.

## How to run or test it

These commands need the Linux developer machine, Docker Compose and Python 3.
The journey command wipes and rebuilds the fixture twice.

```sh
infra/odoo/start.sh
python3 infra/odoo/checks.py
python3 infra/odoo/journey.py
infra/odoo/stop.sh
```

## Where to read more

- [README.robot.md](README.robot.md): accounts, private files, network rules and image versions.
- [Reviewed runtime licences](licences.md): licences for Odoo and this test setup.
- [Planned Odoo access using each person's rights](../../plan.md#per-user-mcp-credentials-eg-per-user-odoo).
