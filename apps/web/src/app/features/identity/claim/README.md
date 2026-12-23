# First-owner setup

This folder shows the page where someone becomes the first owner of a new OpenCrane installation. They sign in, enter their name and contact email, and use the one-time code supplied by the installer.

## What it is responsible for

- Checks whether the person is signed in before showing the form.
- Sends the claim and clears the code from its input when submitted.
- Explains refusals such as an expired code or an existing owner.
- Confirms saved ownership and links to model setup and the workspace while permissions are prepared.

## Main files

| File | What it does |
| --- | --- |
| `claim.component.ts` | Checks sign-in and sends the first-owner request. |
| [Form](claim.component.html) and [styles](../../../sign-in/entry-form.css) | Draw the setup form and its result. |

## How it connects

[Page selection](../../../README.md) opens this screen at `/claim`.
[The server](../../../../../../server/README.md) checks the one-time code and records ownership.
After setup, owners can appoint a successor or step down in
[People & groups](../../people/ownership/README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/identity/claim/*.spec.ts'
```
