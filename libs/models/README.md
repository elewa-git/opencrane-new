# Models

## What this is

The AI access and spending library for OpenCrane.
This library checks model availability, access and spending limits. It manages
tool rules and approvals for organisations and individuals. When enabled, it
verifies a member’s ChatGPT sign-in and keeps their grant and plan limits private.
`apps/server` starts the [models process](../../GLOSSARY.md#models-process) separately.

## Where it fits

This library belongs to the back-end layer. [apps/server](../../apps/server/README.md)
uses it for requests from the website, and [apps/ops](../../apps/ops/README.md)
uses it in background workers. [apps/computer](../../apps/computer/README.md)
uses its model choices and private caller checks.
The models process runs beside [agentgateway](../../GLOSSARY.md#agentgateway-ai-gateway),
which forwards AI calls. Saved events decide access and spending;
read tables locate the saved records needed for each tool decision without replaying earlier chat messages.
A missing record or history still catching up prevents a new send.

```mermaid
flowchart LR
  server["apps/server<br/>back end"] -.->|membership, signed offer checks, failed replies, refresh and approvals| models["libs/models<br/>AI access and spending"]
  ops["apps/ops<br/>background workers"] -.-> models
  computer["apps/computer<br/>assistant computers"] -.-> models
  models -->|checks personal sign-in when enabled| chatgpt["OpenAI<br/>ChatGPT sign-in"]
  models -.->|test replies and plan limits offline| standin["Development model and simulated usage"]
  models <-->|personal test replies and AI, tool and web checks| gateway["agentgateway<br/>AI gateway"]
  models -.->|checks personal sign-in and passes| auth["libs/auth and libs/authz<br/>passes and permissions"]
  models -.->|reads and saves spending, access choices and Memory grants| store["libs/event-store<br/>saved event log"]
  models -.->|reads spending and decision records| projections["libs/projections<br/>read tables"]
```

## What it is responsible for

- Read the latest admission and role for Account and assistant setup without changing access.
- Choose models for tasks, save the chat default and check provider choices for new turns.
  An admin can set the default once the connection is reachable and a model has answered.
- Check that the connection is still ready before pausing new model calls.
- Check current membership, grants and permissions before allowing calls.
  Identify a refused model grant so the chat can explain lost access.
- Renew ChatGPT access privately. In tests, use one store for sign-in and private replies.
  Report failed trials and later replies privately. Only a successful reply qualifies the plan.
  Check the selected offer against the current sign-in before a private message is saved.
- Check supervised web requests against the organisation’s optional domain list,
  including personal chats with Memory on. Save each connection in Activity.
- Keep limits in euro cents and add fractional charges before applying a limit.
- Read newer budget events before returning organisation totals, even if the spending
  worker has stopped updating its read table.
- Calculate a member’s own monthly use and assigned limit for their Account card.
- Record a call ID before sending and count its reported cost once.
- Stop further spending when a turn's allowance or a spending limit is exhausted.
- Check tool rules, approvals and the current reviewed tool list before sending a call.
- Check selected personal accounts and record credential releases before tool calls.
- Check access to saved memory and refuse calls that rely on facts no longer usable.
- Check the member’s Recall, Remember, Correct and Forget calls in personal chats.
  Remember reuses the policy checked for that call while still checking current
  permissions, changed tool rules and expiry.
- Prepare gateway settings while unchanged tool checks run, and check that the running
  gateway has accepted them.
- Record ownership, model grants and personal Memory read and write grants, and provide safe account records.
  Ownership setup rereads the owners if another event arrives before the first
  ownership record is saved. This covers both development startup and token claims.
- Check private image scan results and support cleanup of stored credentials.

Not built yet:

- Run automatic routines or native child tasks.
- Use company accounts in live tool calls.
- Start hosted tool images or wake private tool instances.

Members can ask for add-ons. Owners and admins can link a reviewed tool or
decline with a reason. These commands save events without granting tool access.

## Processes it handles

1. **An assistant makes an AI call.** The gateway asks the models process to check
   access and spending. It routes personal test calls to that process for the reply.
2. **A call finishes.** The library counts reported usage towards each applicable
   limit. Running calls may finish above the limit. New paid calls then pause.
   Missing usage stays open for review without reducing the available budget.
   Reading a saved outcome never repeats the call.
3. **An admin changes access or spending.** The library checks their rights and saves
   the change as an [event](../../GLOSSARY.md#event). Background workers update
   the permission service and spending read tables from those saved changes.
4. **An assistant uses a tool.** The library checks the reviewed tool, the admin rule
   and the requester’s own Allow, Ask or Block choice. Admin Ask and Block always apply.
   A tool that needs approval saves a readable review and can use only its own approval, once.
   Changed access or a blocked tool prevents a new send.
   A successful check of the same tool catalogue keeps the current access decision valid.
   Renewal reads new saved events after its first read, so old checks do not slow each renewal.
   Memory tool decisions reuse that checked policy and registration.
   Shared side chats cannot use a tool server or prepare personal Memory.
5. **A person chooses a personal account.** The website can check the reviewed
   server and its permission settings before offering sign-in. Browser consent checks the session,
   provider state and signed account identity before saving a personal OAuth account.
   It keeps private error causes for the server to turn into safe failure categories.
   The library checks the saved account and
   which assistants may use it. Each call checks access again before releasing its key;
   revoking the account prevents later releases. Expired OAuth access refreshes before
   a turn or tool call. Expected renewal keeps the account Connected. A refused
   refresh asks the person to reconnect. Provider renewal holds no database connection.
   An unchanged tool list can recover without new consent.
6. **An assistant uses saved memory.** Completing onboarding gives the member and their
   own personal assistant permission to read and change that member’s Memory. Shared assistants,
   other members and admins receive none of that access. The library checks the facts loaded by each turn.
   A correction, expiry or loss of access prevents a later call using those facts.
   Initial Memory reads allow busy services to finish every check. Saving a change
   and using a signed tool pass keep their short limits.
   Memory keeps saved access and fact events and reads later changes on its next check.
   Each access check selects events at its own original position.
   Remember keeps the policy it has already checked. Each confirmation
   still checks live permissions, later access changes and the original time limit.

## How to run or test it

Access timing tests can use the event store’s manual clock to control the two-second limit.
Tests can join people with `joinMembers` from `@opencrane/models/testing/members`.
Named options can also apply permissions and read tables after each saved event.

Run these commands from the repository root:

```sh
nice -n 10 npm run typecheck -w libs/models
nice -n 10 npx vitest run libs/models/test/routing.test.ts --maxWorkers=2
```

A small example selects the model for a chat turn:

```ts
import { modelForTask } from '@opencrane/models/routing';

const model = modelForTask('chat_turn');
```

The result is the model name for that task. An unknown task is refused.
Start the running process through the [dev stack](../../infra/dev-stack/README.md).
[README.robot.md](README.robot.md#run-and-test) lists its settings and service tests.
Some tests need disposable databases, a real event broker and the pinned gateway.

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../README.md).
- [README.robot.md](README.robot.md): exact contracts, prices, settings and test details.
- [apps/server](../../apps/server/README.md): requests and the models process entrypoint.
- [apps/ops](../../apps/ops/README.md): workers that apply saved changes.
- [libs/events](../events/README.md): definitions of the changes this library records.
- [libs/authz](../authz/README.md): permissions and access checks.
- [Why NATS holds the event log](../../docs/adr/0001-event-store-nats-jetstream.md).
- [Glossary](../../GLOSSARY.md): shared words used in these guides.
