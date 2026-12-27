# Choosing where to go after sign-in

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Identity in the browser](../README.md) › Choosing where to go after sign-in

**Signing in**

Open the home page → **Check for a session** → Go to welcome or sign-in

Someone opening the home page may already be signed in, or may need the company sign-in
service. The website checks first and picks the right destination. A short wait before the
handoff to company sign-in gives the person time to cancel.

## What it is responsible for

Choose the next welcome step for a signed-in member. Let the person
cancel a pending redirect. Ignore replies after the page closes.

## Main files

The [store](sign-in.store.ts) follows one page visit.
The [sign-in paths](../../../../../libs/protocol/identity/sessions/src/sign-in.ts) identify the waiting page and the page
that explains a rejected attempt.

## How it connects

The sign-in card starts the check, and the welcome reader uses a valid session to choose the
member's next step.

The [sign-in card](../../../src/app/features/identity/sign-in/README.md)
opens the store. The [session contract](../../../../../libs/protocol/identity/sessions/README.md)
checks the reply before the [welcome reader](../../onboarding/entry.ts) chooses a destination.

### Business logic

- A person can cancel the redirect while it is pending.
- Replies that arrive after the page closes are ignored.
- A rejected sign-in attempt has its own page explaining what happened.

## How to run or test it

Run the [identity checks](../README.md#how-to-run-or-test-it).
The [sign-in tests](sign-in.store.spec.ts) include an invalid session,
a cancelled redirect and late replies.
