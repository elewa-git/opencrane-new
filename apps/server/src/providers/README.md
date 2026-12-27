# Providers

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Providers

**Connecting an AI model provider**

Add a provider key → **Check and choose a provider** → Use it for new replies

An assistant needs a working model account before it can answer anyone. Owners and admins
use this part of the server to add a provider, save its key safely and choose the default
for chat. Members can link their own ChatGPT subscription where hosted access is approved.

## What it is responsible for

- Creates providers and records their offered models.
- Stores keys in the secret store and saves only references in the event log.
- Checks the connection and asks for consent before a paid model test.
  The provider’s reported usage determines the charge.
- Reports connection and model-test results without returning keys.
- Sets or moves the chat default to a reachable connection with a passing model test.
  A move also needs permission to manage the old connection.
- Shows saved assistant bindings, counts affected assistants and lists unresolved routines
  before a provider can retire. It checks the payer and spending limits. A
  proposed choice changes nothing.
- Checks that the connection is ready before pausing new model turns. It also records
  when managed provider calls are switched on.

A turn is one message and the assistant's reply. New managed turns use the assistant's chosen provider or the installation default. Renewing, repeating or closing a saved turn keeps its original model and provider. Running turns keep their original path during a pause. Provider lists also report that the model-access requests are available. Starting or cancelling the pause saves a change.

Provider requests report when saved membership or ownership is still being applied. The caller can wait briefly and repeat the same command id after that reply.

[Verification](../../../../libs/protocol/models/verification/README.md) checks the
administrator's command before Models reads the saved settings. Server signs
the request for Agent Gateway. [Provider checks](../../../../libs/protocol/models/provider-checks/README.md)
check the saved request against the chosen connection and revision. A saved
request alone does not show whether the model answered.
Switch-on requires a default provider and waits for earlier calls to reach a final outcome. A lost reply can be checked by its original request id. Repeating switch-on refuses if later evidence has reopened a call for review, even though the original switch-on stays saved. Changes during the retry's reads also refuse it. [Effects](../effects/README.md) explains how uncertain calls are resolved. Conflicting requests cannot return an unsaved provider choice as saved.

The separate models process reads the saved switch-on choice at startup and on later checks. After switch-on, it takes the provider key selected for each checked call. A leftover fallback-key setting stops startup; an older running process exits and needs restarting. Gateway configuration reloads keep the same provider mode. Both server processes use the same conversation-key protection in a packaged installation.

Dependency requests check for saved routines through one indexed database position.
They require the routine table to have caught up with the event log. Older and retired
routines still mean that complete dependency information is unsupported. A failed read
cannot report an empty result, and current permissions are checked before returning it.
The retirement preview also shows safe routine names and saved positions. It cannot
confirm retirement because routine model bindings and the retirement command are not built.
Provider details show a saved retirement and its reviewed choices, even if a late
connection check succeeds. A retired connection keeps its key in custody and cannot
take a new key, model selection or check. Confirming retirement is still unavailable.

## Main files

| File | What it does |
| --- | --- |
| [routes.ts](routes.ts) | Handles provider lists, keys, verification, model choices, pauses and switch-on. Ask [Models](../../../../libs/models/main/src/selection/providers/provider-change.ts) for a saved result after a lost reply. |
| [personal-plan.ts](personal-plan.ts) | Handles sign-in, membership and redirects. Ask [Models](../../../../libs/models/main/src/admission/chatgpt/plan-client.ts) for the account result. |
| [README.robot.md](README.robot.md) | Describes chat defaults, pauses and retirement previews. |

## How it connects

The website sends these requests, and once an admin picks a provider and priced model and
accepts the charge, a dedicated agent sends only a fixed test through Agent Gateway. The
separate reachability check lists available models and cannot prove paid requests work.

The [server](../../README.md) registers these requests for the [website](../../../web/README.md). [Models](../models/README.md) controls who may use each model. The [models library](../../../../libs/models/README.md) owns provider rules and saved changes; [chat](../chat/README.md) uses the saved choice when starting work. Verification goes through the models process and AI gateway rather than calling a provider directly from these routes.

```mermaid
flowchart LR
  web["apps/web<br/>provider pages"] -->|requests including chat default choice| routes["providers<br/>server routes"]
  routes -.-> models["libs/models<br/>providers, personal plans and retirement"]
  models -->|reads provider, payer and spending changes| store["event log<br/>saved changes"]
  routes -->|reads progress| tables["read tables<br/>routine view"]
```

Browse [all server entry points and request handlers](../README.md).

### Business logic

- The chat default needs a reachable connection and a passing model test, and a paid test
  needs consent first.
- Moving the default also needs permission to manage the old connection.
- Running turns keep their original model and provider during a pause or a later change.
- Linking a personal plan leaves the chat provider, permissions and payer unchanged.
- Before a provider can retire, the affected assistants and unresolved routines are shown,
  and a proposed choice changes nothing.

<details>
<summary>Technical details</summary>

This folder lets owners and admins connect OpenCrane to AI model providers. It handles provider settings, safely saving a key, checking the connection and choosing which provider an assistant uses.

Members can also link their own ChatGPT subscription on installations approved
for hosted access. The models process stores the grant separately from shared keys.
A member can see their own plan limits when available. Linking leaves the chat
provider, permissions and payer unchanged. In offline tests the server uses Models
to sign each private message's plan choice separately. The member can check why a later reply failed.

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/providers/verification
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/providers/changes
```
