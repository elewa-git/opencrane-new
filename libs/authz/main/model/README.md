# Permission rules

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Authz](../../README.md) › [Authz (permissions)](../README.md) › Permission rules

**Defining permission rules**

Update both rule files → **Check that the files agree** → Load the rules into OpenFGA

Private chats must stay private, and only the right people should change organisation
settings. The files here state which relationships give access to chats, routines, models,
tools and settings. One version is for people to read and the other is loaded into OpenFGA,
the service that answers access questions. They hold the rules only, while each person's
current access is built from saved changes.

## What it is responsible for

- Defines which relationships can give someone access.
- Requires current membership as well as a role for organisation owners and admins.
- Keeps conversation participation separate from permission to manage participants.
- Keeps routine metadata readable after retirement while removing management rights.
- Describes explicit grants for resources such as models and tools.
- Keeps a readable description and the version installed by the application together.

## Main files

| File | What it does |
| --- | --- |
| `v1.fga` | Describes the permission rules in OpenFGA's text format. |
| `v1.json` | Holds the same rules in the data format sent to OpenFGA. |

## How it connects

The [permissions library](../README.md) installs these rules in
[OpenFGA](../../../../GLOSSARY.md#openfga-permissions-service), the service that answers
access questions. The [client code](../src/client.ts) loads the data file during
setup. The [permission tests](../test/projection.test.ts) check that both files agree.

```mermaid
flowchart LR
  authz["Permissions library"] --> model["model<br/>permission rules"]
  authz --> src["src<br/>checks and updates"]
  authz --> tests["test<br/>permission checks"]
```

### Business logic

- An organisation owner or admin needs current membership as well as the role.
- Taking part in a chat does not give someone permission to manage its participants.
- A retired routine can no longer be managed, but people with permission can still read its
  metadata.

### Scope

These files describe the rules, rather than keeping each person's current access.
The library builds that access from the saved history of changes.

## How to run or test it

Check that the readable rules and installed model agree. Use the service setup in the [permissions
guide](../README.md). Run this from the repository root.

```sh
nice -n 10 npm test -- libs/authz/main/test/projection.test.ts -t "versioned DSL"
```
