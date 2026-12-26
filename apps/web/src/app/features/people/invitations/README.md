# Accepting an invitation

People follow an invitation link to join an organisation with the right
signed-in account. The person who sent the link cannot accept it for them.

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

The [invitation drawer](../elements/README.md) gives an operator a link to send.
[Server](../../../../../../server/src/members/README.md) checks which account
can accept it. The [welcome entry decision](../../../../../state/onboarding/README.md#entry-after-sign-in) chooses
the next page once membership is available.

## How to run or test it

The [store tests](../../../../../state/people/invitations/accept/invitation-join.store.spec.ts) check cancellation and separate visits.
The [screen tests](invitation-join.component.spec.ts) open the application on
an invitation URL. Run them from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/invitation-join.component.spec.ts'
```
