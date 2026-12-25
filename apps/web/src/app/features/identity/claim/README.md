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
| `claim.component.ts` | Clears the code and forwards the form. |
| [Page states](../../../../../state/identity/claim.types.ts) | Explain when to sign in, claim or continue setup. |
| [Claim store](../../../../../state/identity/claim.store.ts) | Checks sign-in and submits the request. |
| [Form](claim.component.html) and [styles](claim.component.css) | Use the [shared form rules](../../../elements/entry-form.css) for setup and its result. |

## How it connects

[Page selection](../../../README.md) opens this screen at `/claim`.
[The server](../../../../../../server/README.md) checks the one-time code and records ownership.
After setup, owners can appoint a successor or step down in
[People & groups](../../people/ownership/README.md).

## How to run or test it

The screen checks that the code leaves the input before the reply arrives.
The [store tests](../../../../../state/identity/claim.store.spec.ts) check
sign-in, refusal and the result. From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/identity/claim/*.spec.ts'
```
