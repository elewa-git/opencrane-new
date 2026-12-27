# Accepting an invitation

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [People and groups](../README.md) › Accepting an invitation

**Joining an organisation**

Receive an invitation link → **Sign in and accept the invitation** → Open the first page

Someone invited to an organisation needs to join with the right account. This page checks
the link, asks them to sign in and waits for them to accept. It then finds the first page
they should see.

## What it is responsible for

- Check the invitation address before asking the person to sign in.
- Keep the same return address if sign-in needs to be repeated.
- Wait for the person to accept, then find their first page.
- Keep the original command ID if a reply is lost and the display name is unchanged.

## Main files

- [Invitation screen](invitation-join.component.ts) checks the link and forwards the submitted name.
- [Invitation store](../../../../../state/people/invitations/accept/invitation-join.store.ts) checks sign-in and follows the original acceptance request.
- [Form](invitation-join.component.html) shows the display name and sign-in choices.
- [Shared styles](../../../elements/entry-form.css) keep the form consistent with first-owner setup.

## How it connects

An operator gets the link from the invitation drawer and sends it, and Server checks which
account can accept it.

The [invitation drawer](../elements/README.md) gives an operator a link to send.
[Server](../../../../../../server/src/members/README.md) checks which account
can accept it. The [welcome entry decision](../../../../../state/onboarding/README.md#entry-after-sign-in) chooses
the next page once membership is available.

### Business logic

- The person who sent the link cannot accept it for someone else.
- Repeating sign-in returns the person to the same invitation.
- If a reply is lost and the display name is unchanged, the page follows the original
  acceptance.

## How to run or test it

The [store tests](../../../../../state/people/invitations/accept/invitation-join.store.spec.ts) check cancellation and separate visits.
The [screen tests](invitation-join.component.spec.ts) open the application on
an invitation URL. Run them from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/invitation-join.component.spec.ts'
```
