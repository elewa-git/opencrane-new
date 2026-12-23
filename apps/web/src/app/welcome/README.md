# Choosing where setup resumes

After sign-in or an invitation, the website asks which setup step is next.
People can also open a workspace link directly. A completed or skipped setup
lets them keep the requested address.

## What it is responsible for

Wait briefly if the server is still applying a new membership. Distinguish a
signed-out account from a permission refusal or a temporary failure. Stop
waiting when the person leaves the page.

## Main files

- [entry.ts](entry.ts) asks for the next step and recognises its destination.
- [entry.spec.ts](entry.spec.ts) checks the wait, cancellation and replies.
- [Entry contract](README.robot.md) records when the browser can repeat a read.

## How it connects

[Sign-in](../sign-in/README.md), [invitation acceptance](../features/people/invitations/README.md)
and [workspace navigation](../README.md) use the same entry decision.
The [server](../../../../server/src/onboarding/README.md) supplies the next
step. The [welcome screens](../features/agents/welcome/README.md) show the
survey, persona review and welcome chat.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/welcome/entry.spec.ts'
```
