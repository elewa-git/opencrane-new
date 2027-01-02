# First-owner setup

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Identity](../README.md) › First-owner setup

**Setting up a new organisation**

Receive the installer's code → **Claim ownership** → Set up AI models

A new installation needs one person to take charge before others can rely on it. On this
page, that person signs in, enters their name and contact email, and uses the one-time code
from the installer to become the first owner.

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

The server checks the code and records ownership, and the page then links the new owner to
model setup and the workspace.

[Page selection](../../../README.md) opens this screen at `/claim`.
[The server](../../../../../../server/README.md) checks the one-time code and records ownership.
After setup, owners can appoint a successor or step down in
[People & groups](../../people/ownership/README.md).

### Business logic

- The form appears only after the person has signed in.
- The code is cleared from its input as soon as the claim is submitted.
- An expired code or an existing owner leads to a refusal with an explanation.
- Saved ownership is confirmed while permissions are still being prepared.
- Owners can later appoint a successor or step down in People & groups.

## How to run or test it

The screen checks that the code leaves the input before the reply arrives.
The [store tests](../../../../../state/identity/claim.store.spec.ts) check
sign-in, refusal and the result. From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/identity/claim/*.spec.ts'
```
