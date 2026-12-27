# Account and onboarding routes

The website asks Server where a member should go after sign-in. These routes
identify the member, collect Account details and return the next page, current
progress or the original result of a save.

## What it is responsible for

- Register the paths from [Protocol](../../../../libs/protocol/agents/onboarding/src/routes.ts).
- Check the session and origin. Validate the command for this form before calling Agents.
- Read account details and show when group membership is still updating.
- Return an authorised reply for a saved step, revision or welcome answer.
- Translate conflicts, refusals and unavailable dependencies into HTTP replies.

## Main files

- [account.ts](account.ts) returns the account summary and setup link.
- [routes.ts](routes.ts) connects the survey, persona and welcome requests to Agents.
- [options.types.ts](options.types.ts) adds the member lookup to the inputs used by Agents.

## How it connects

[Members](../members/README.md) identifies the signed-in person. Account checks
current access after reading the profile, even if the profile read failed.
It uses the [directory diagnostics](../members/directory/read-failure.ts) and
[member replies](../members/shared/README.md) to keep private errors out of the browser.

The [personal onboarding packages](../../../../libs/agents/personal/onboarding/README.md)
check the saved order, encrypt private answers and record each change.
The member can reload while the final answer awaits confirmation from Ops.
The [chat bridge](../chat/turns/bridge-conversation.ts) uses the approved persona
for eligible personal turns.

```mermaid
flowchart LR
  web["Website"] -->|HTTP| routes["Server · Account and welcome"]
  routes -.->|checks session| members["Members"]
  routes -.->|names the saved state| progress["Protocol · progress"]
  routes -.->|reads progress and saves commands| agents["Agents · personal onboarding"]
  ops["Ops"] -.->|confirms saved answers| agents
  agents -.->|reads and appends| store["Event Store"]
```

See the [HTTP contracts](README.robot.md) for reply fields and error handling.
Browse [all Server entry points and request handlers](../README.md).

## How to run or test it

Run from the repository root with NATS and a disposable PostgreSQL database.

```sh
nice -n 10 npx vitest run apps/server/test/identity/account/account-http.test.ts apps/server/test/survey/survey-http.test.ts
nice -n 10 npx vitest run apps/server/test/identity/welcome/approved-persona.test.ts
```
