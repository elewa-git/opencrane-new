# Account and page test data

Show a signed-in member the right pages when the replies for different parts
of the organisation arrive separately.

## What it is responsible for

Keep the member profile and the initial connection state predictable. Let each
page test choose a successful read, missing access or an incomplete reply.

## Main files

- [Account fixture](account-fixture.ts) supplies a profile and an idle connection.
  It waits for the page to display account details after a reply.
- [Page replies](app-reply.types.ts) describe the data and failures the application
  can receive during these checks.

## How it connects

The [application tests](../../../src/app/app.component.spec.ts) and
[account tests](../../../src/app/features/account/README.md) can share the same
identity without sharing a live connection. Protocol defines the successful replies.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/app.component.spec.ts' --include='src/app/features/account/**/*.spec.ts'
```
