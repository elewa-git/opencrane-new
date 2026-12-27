# Choosing where to go after sign-in

The home page checks whether the member has already signed in. A separate
page waits briefly before handing the browser to the company sign-in service.

## What it is responsible for

Choose the next welcome step for a signed-in member. Let the person
cancel a pending redirect. Ignore replies after the page closes.

## Main files

The [store](sign-in.store.ts) follows one page visit.
The [sign-in paths](../../../../../libs/protocol/identity/sessions/src/sign-in.ts) identify the waiting page and the page
that explains a rejected attempt.

## How it connects

The [sign-in card](../../../src/app/features/identity/sign-in/README.md)
opens the store. The [session contract](../../../../../libs/protocol/identity/sessions/README.md)
checks the reply before the [welcome reader](../../onboarding/entry.ts) chooses a destination.

## How to run or test it

Run the [identity checks](../README.md#how-to-run-or-test-it).
The [sign-in tests](sign-in.store.spec.ts) include an invalid session,
a cancelled redirect and late replies.
