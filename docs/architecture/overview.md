# How requests move through OpenCrane

Start here to see which program handles a request. Read the
[event catalogue](events.md) for event contracts and reactions, and the
[glossary](../../GLOSSARY.md) for the words used here.
The drawings show today's code, including checks that can refuse a request.
They do not claim that every path has passed a live installation test.

## Running programs

A folder holds our code or configuration. For an outside program, the start file
below configures or launches it. Its implementation lives outside this repository.
Workers run separately for each job, such as updating chat tables or handling events.
The `models` script in `apps/server/package.json` starts the models process.

| Program | Folder | Start file | Job |
| --- | --- | --- | --- |
| Browser app | `apps/web` | `apps/web/src/main.ts` | Shows chat and settings and talks to the server. |
| Server | `apps/server` | `apps/server/src/main.ts` | Checks browser requests, saves commands and carries chat progress. |
| [Models process](../../GLOSSARY.md#models-process) | `apps/server` | `apps/server/src/models-main.ts` | Checks calls, keeps budgets and starts the gateway. |
| Background worker | `apps/ops` | `apps/ops/src/worker.ts` | Updates read tables and permissions, runs reactions and manages computers. |
| [Bridge](../../GLOSSARY.md#bridge) on each [computer](../../GLOSSARY.md#computer) | `apps/computer` | `apps/computer/src/bridge.ts` | Passes work to Codex and sends reports back to the server. |
| [Codex](../../GLOSSARY.md#codex) | `apps/computer` | `apps/computer/src/bridge.ts` | Runs the assistant's turn and calls models and tools. |
| [agentgateway](../../GLOSSARY.md#agentgateway-ai-gateway) | `libs/models` | `libs/models/src/gateway.ts` | Asks permission before forwarding model and published tool calls. |
| [NATS JetStream](../../GLOSSARY.md#nats) | `infra/nats` | `infra/dev-stack/compose.yaml` | Stores events and delivers them to readers and workers. |
| [PostgreSQL](../../GLOSSARY.md#postgresql-database) | `infra/dev-stack` | `infra/dev-stack/compose.yaml` | Holds read tables built from events. |
| [OpenFGA](../../GLOSSARY.md#openfga-permissions-service) | `infra/dev-stack` | `infra/dev-stack/compose.yaml` | Answers permission questions using records built from events. |

NATS holds the only true record of changes. PostgreSQL tables and OpenFGA records
can be rebuilt. Commands check current access and append to one event stream.
A [pass](../../GLOSSARY.md#pass) proves who is calling and expires shortly.

## A chat turn

This example uses an assistant paid for by the organisation. The computer was already assigned by
`computer.claimed` after `assistant.created`, in `apps/ops/src/lifecycle.ts`.
If it is asleep, the server records a request to resume. The worker starts it through
Kubernetes and installs its pass before recording readiness. A running computer skips this.

```mermaid
sequenceDiagram
    participant Browser
    participant Server
    participant Log as NATS
    participant Worker
    participant Bridge as Computer bridge
    participant Codex
    participant Tables as PostgreSQL
    Browser->>Server: 1. Send message
    Server->>Log: 2. message.posted
    opt Computer is asleep
        Server->>Log: 3. computer.resumed
        Log-->>Worker: 4. Read lifecycle events
        Worker->>Bridge: 5. Start computer and install pass via Kubernetes
        Worker->>Log: 6. computer.ready
    end
    Server->>Bridge: 7. Send waiting turn
    Bridge->>Server: 8. Report agent.turn_started
    Server->>Log: 9. agent.turn_started
    Server->>Log: 10. computer.turn_started after access checks
    Server-->>Bridge: 11. Acknowledge with turn pass
    Bridge->>Codex: 12. Start turn
    Note over Codex: Model calls follow the next drawing
    Codex-->>Bridge: 13. Reply text and turn completion
    Bridge->>Server: 14. Report progress and ending
    Server->>Log: 15. agent.message_delta and agent.turn_completed
    Log-->>Worker: 16. Read saved conversation events
    Worker->>Tables: 17. Update chat read tables
    Server->>Tables: 18. Read new chat rows
    Server-->>Browser: 19. Stream saved rows over WebSocket
```

- **1–2:** `message.posted` starts in `apps/server/src/chat/commands.ts`.
  `apps/web/src/app/chat/chat-session.ts` sends it through `apps/server/src/chat/routes.ts`.
- **3–6:** `apps/server/src/chat/bridge-conversation.ts` calls the resume command in
  `apps/ops/src/lifecycle.ts`. That file saves `computer.resumed`, reads lifecycle
  events, starts the computer, installs its pass and saves `computer.ready`.
- **7:** `apps/server/src/chat/bridge-conversation.ts` sends the waiting turn.
- **8–11:** `apps/computer/src/turn-runner.ts` reports `agent.turn_started`.
  `apps/server/src/chat/bridge.ts` records it through `apps/server/src/chat/reports.ts`,
  then calls `apps/server/src/chat/turns.ts` to save `computer.turn_started`.
  `apps/server/src/chat/turn-credentials.ts` supplies the pass after current checks.
- **12–14:** `apps/computer/src/turn-runner.ts` starts Codex, receives text and completion
  and sends `agent.message_delta` and `agent.turn_completed` reports.
- **15:** `apps/server/src/chat/bridge.ts` saves reports through `apps/server/src/chat/reports.ts`.
- **16–17:** `apps/ops/src/worker.ts` runs the conversation projection through
  `libs/projections/src/runner.ts` to update PostgreSQL.
- **18–19:** `apps/server/src/chat/realtime.ts` reads the chat tables and sends rows
  after checking access. Reloading uses `apps/server/src/chat/history.ts`.

## A gateway decision and budget settlement

This drawing follows a chat model call paid for by the organisation. The models process
checks the computer, active turn, requester, assistant, grants and paying group.
It compares recorded spending with the applicable limits in `libs/models/src/state.ts`.
The call that takes spending over a limit can finish. Once its charge is recorded,
the next paid call stops.

```mermaid
sequenceDiagram
    participant Computer
    participant Gateway as agentgateway
    participant Models as Models process
    participant Log as NATS
    participant Provider as Model provider
    participant Worker
    Computer->>Gateway: 1. Send model request
    Gateway->>Models: 2. Ask permission through extAuthz
    alt Recorded spending has reached a limit for the first time
        Models->>Log: 3. budget.exhausted
        Models->>Log: 4. decision.recorded with deny
        Models-->>Gateway: 5. Refuse the request
    else Access and budget allow the call
        Models->>Log: 6. budget.reserved with zero cents
        Models->>Log: 7. decision.recorded with allow
        Models->>Log: 8. budget.call_dispatch_admitted
        Models-->>Gateway: 9. Allow with the id for reporting usage
        Gateway->>Provider: 10. Send model request
        Provider-->>Gateway: 11. Stream reply and report usage
        Gateway-->>Computer: 12. Stream reply
        Gateway-->>Models: 13. Record usage through its output log
        Models->>Log: 14. effect.observed
        Log-->>Worker: 15. Deliver the observed effect
        Worker->>Models: 16. Ask to settle that saved effect
        Models->>Log: 17. budget.settled
    end
```

- **1–2:** `apps/computer/src/proxy.ts` forwards the model request.
  `libs/models/src/gateway.ts` tells agentgateway to ask the models process
  for permission through `extAuthz`. `libs/models/src/decision.ts` receives the request.
- **3–5:** `libs/models/src/actor.ts` saves `budget.exhausted` when a new check
  finds that recorded spending has reached a limit.
  `libs/models/src/decision.ts` saves `decision.recorded` with deny and refuses the call.
  Other access refusals and existing budget stops can deny without a new exhaustion event.
- **6–9:** `libs/models/src/decision.ts` calls `libs/models/src/call-retry.ts`.
  The `budget.reserved` event gives the call an id to match its usage report.
  It sets aside zero cents. After the allow decision, the models process checks
  spending and access again before saving `budget.call_dispatch_admitted`.
- **10–13:** `libs/models/src/gateway.ts` configures the provider route, reply stream
  and usage log. `apps/computer/src/proxy.ts` forwards the streamed reply to Codex.
- **14:** `libs/models/src/gateway.ts` reads usage. `libs/models/src/actor.ts` records
  `effect.observed`. Missing or uncertain usage can instead produce `effect.uncertain`.
  It cannot be treated as a confirmed zero cost.
- **15–17:** `apps/ops/src/worker.ts` registers `libs/models/src/settlement-handler.ts`
  for observed and resolved effects. It calls the models process, where
  `libs/models/src/decision.ts` loads that saved effect and `libs/models/src/actor.ts`
  saves `budget.settled`. `effect.resolved` supports a person's later cost resolution.

### A personal ChatGPT plan

Only offline tests supply a personal model provider. The packaged service supports
account linking. See [personal sign-in](../../apps/server/README.robot.md#personal-chatgpt-sign-in).
For a private turn with a signed plan choice, `libs/models/src/routing.ts` selects
the personal route through agentgateway. The models process checks the member,
turn and consent in `libs/models/src/decision-context.ts`. It records the decision and
dispatch without a `budget.reserved` event. `libs/models/src/chatgpt/responses.ts`
rechecks access before sending the request to the personal provider. A refusal
cannot switch the call to the organisation. Tools and Memory still go through
the gateway and require their usual permissions.

## An approval

An Ask tool call waits while its exact action is shown to the requester.
`tool.approval_requested` records that waiting action, including the encrypted review.
`decision.recorded` with outcome `ask` records the gateway decision.
The computer keeps the original Codex tool response open. After approval it renews
its pass and resends the same call once. The requester can also save a rule for
future calls. That choice cannot approve the waiting action.

```mermaid
sequenceDiagram
    participant Computer
    participant Gateway as agentgateway
    participant Models as Models process
    participant Log as NATS
    participant Server
    participant Browser
    participant Tool as Tool server
    Computer->>Gateway: 1. Call an Ask tool
    Gateway->>Models: 2. Ask permission
    Models->>Log: 3. tool.approval_requested
    Models->>Log: 4. decision.recorded with ask
    Models-->>Gateway: 5. Refuse with approval id
    Gateway-->>Computer: 6. Return approval required
    Computer->>Server: 7. Signal approval_waiting
    Browser->>Server: 8. Read approval cards
    Server-->>Browser: 9. Show the action to its requester
    Browser->>Server: 10. Approve or reject
    Server->>Log: 11. approval.decided
    Log-->>Server: 12. Read saved approval state
    Server->>Computer: 13. Signal approval_settled
    opt Approved and still allowed
        Computer->>Gateway: 14. Resend the exact held call once
        Gateway->>Models: 15. Check the bound approval again
        Models->>Log: 16. approval.used
        Models->>Log: 17. decision.recorded with allow
        Models-->>Gateway: 18. Allow with a dispatch pass
        Gateway->>Models: 19. Dispatch through the models process
        Models->>Tool: 20. Send after final checks and admission
        Tool-->>Models: 21. Reply
        Models-->>Gateway: 22. Return tool result
        Gateway-->>Computer: 23. Complete the original tool response
    end
```

- **1–6:** `apps/computer/src/mcp-proxy.ts` forwards the call through the route in
  `libs/models/src/gateway.ts`. `libs/models/src/decision.ts` calls
  `libs/models/src/approvals.ts`, which saves `tool.approval_requested`.
  The decision code then saves `decision.recorded` with ask and returns the approval id.
- **7:** `apps/computer/src/turn-runner.ts` sends the waiting signal through
  `apps/computer/src/channel.ts`. A signal is a hint to read saved events, not permission.
- **8–11:** `apps/server/src/chat/approvals.ts` reads cards and checks the requester,
  current access and the browser's write protection. `libs/models/src/approvals.ts`
  records `approval.decided`. Some actions also need a recent sign-in confirmation.
- **12–14:** `apps/server/src/chat/bridge-approvals.ts` reads saved state and wakes the
  computer. `apps/computer/src/approval-holds.ts` renews the pass and sends once through
  `apps/computer/src/mcp-proxy.ts`. Rejection, expiry or cancellation ends the wait.
- **15–18:** `libs/models/src/decision.ts` repeats the checks.
  `libs/models/src/approvals.ts` saves `approval.used` by conditional append before
  the allow decision and dispatch pass. The approval binds the requester, turn,
  tool revision, connection and arguments. A changed action cannot use it.
- **19–23:** `libs/models/src/gateway.ts` routes dispatch back to
  `libs/models/src/mcp-dispatch.ts`. It consumes the pass, checks current access and
  policy, records `budget.call_dispatch_admitted` and `mcp.dispatch_admitted`,
  then sends the action to the tool. The result returns
  through the gateway to the held response in `apps/computer/src/mcp-proxy.ts`.

`libs/models/src/approvals.ts` also records `approval.expired` and `approval.cancelled`
when the wait ends. An uncertain outcome is never an automatic reason to resend.
A separate requester retry needs saved proof that nothing was sent and the original
call still held on the computer. `apps/server/src/chat/approvals.ts` checks that proof
before `libs/models/src/approvals.ts` records `approval.retry_requested`.
`apps/computer/src/approval-holds.ts` allows that separate retry once.
