# Onboarding test fixtures

Bring a signed-in member to the point where Server can open a personal chat.

## What it is responsible for

Follow the sign-in redirect in survey tests. Save survey and welcome examples
in a member's personal stream for tests that start after welcome. Let each
scenario choose whether to update the personal settings projection.

## Main files

- [Survey server](survey-server.ts) runs real routes and coordinates writes from two devices.
- [Sign-in](onboarding-login.ts) returns the destination chosen by the authentication
  callback. Ask for HTML to check the page a browser opens after a refusal.
- [Completed welcome](completed-welcome.ts) saves answers and the final completion receipt.
- [Welcome fields](welcome-example.types.ts) link those examples to one survey and final answer.

## How it connects

The [survey routes](../../survey/survey-http.test.ts) use the test identity provider.
[Chat setup](../../models/plans/personal-chat-setup.test.ts) and
[welcome ordering](../../identity/welcome/welcome-ordering.test.ts) use the event catalogue
and the same survey history reader as Server.

## How to run or test it

Run the survey and ordering checks with the test services available.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/survey/survey-http.test.ts \
  apps/server/test/identity/welcome/welcome-ordering.test.ts
```
