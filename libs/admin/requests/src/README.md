# Browser permission checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Administration](../../README.md) › [Permission routes](../README.md) › Browser permission checks

**Checking permission requests**

Check session and installation → **Check origin and restore state for changes** → Pass the member to the operation

A permission operation needs to know which member is asking before it can check their
authority. The route code here checks the browser session, organisation and installation,
and checks the browser origin for changes. It refuses changes while a restored installation
is under review and keeps public replies consistent when an operation refuses access or
cannot confirm a change.

## What it is responsible for

Check sessions, organisation, silo and browser origin. Keep the public response
consistent when an operation refuses access or cannot confirm a change.

## Main files

- [permission-routes.ts](permission-routes.ts) registers each path and checks the caller.
- [permission-routes.types.ts](permission-routes.types.ts) defines the host's ten operations.
- [restore.ts](restore.ts) refuses a write while the installation is under review after a restore.

## How it connects

[Auth](../../../auth/README.md) checks the browser session. The host supplies
a membership feed. [Permissions](../../permissions/README.md) checks current authority.

<details>
<summary>Technical details</summary>

Identify a member before dispatching a request to review or change access.

</details>

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
