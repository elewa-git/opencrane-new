# Development stack

[OpenCrane](../../README.md) › [Infrastructure](../README.md) › Development stack

**Trying a change before release**

Prepare the developer machine → **Start a private OpenCrane copy** → Check the change in a browser

## What this is

A developer changing chat or spending needs a safe place to see the whole product working.
These tools start OpenCrane on one machine with test sign-in and a free stand-in for the AI
model. The developer can then sign in, send a message and check that the reply is still
there after a reload.

## Where it fits

Developers and the daily check use the running copy to follow real browser journeys and keep
the results.

```mermaid
flowchart LR
  stack["infra/dev-stack<br/>local OpenCrane and free model"] -->|uses local Kubernetes| devbox["infra/devbox<br/>machine setup"]
  stack -->|starts and checks services| services["NATS, PostgreSQL and OpenFGA<br/>events, tables and permissions"]
  stack -->|starts file services| files["MinIO and ClamAV<br/>files and scanning"]
  stack -->|starts apps and connects personal Memory tools| apps["Server, website and workers<br/>OpenCrane apps"]
  stack -->|prepares test sign-in| zitadel["Zitadel<br/>sign-in service"]
  stack -->|checks tool calls and personal consent through TLS| demo["Demo tool server<br/>synthetic effects"]
  stack -.-> isolation["libs/isolation and libs/computers<br/>computer checks and wake tests"]
  stack -.->|reuses website proxy handling| package
  stack -->|installs, shares runtime defaults, checks rollback and restores releases| package["infra/package<br/>Helm install"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is a spare copy free?"} -->|Yes| yesPath["Run the daily check"]
  decision -->|No| noPath["Record a skipped run"]
```

- Each developer claims one of two spare copies, with its own data and private keys. Cleanup
  removes only the claimed copy.
- An approval allows one use of the demo tool, and Stop cancels even an approved call.
- The daily check starts a fresh copy and removes it afterwards. If both copies are busy, it
  records a skipped run.
- Package updates begin with a backup. If an update fails, the previous images can be
  restored while their approval is valid. An operator can resume an interrupted rollback.

<details>
<summary>Technical details</summary>

Run OpenCrane locally to check chat, files, spending and organisation settings.
Personal assistant tests finish welcome before sending a message.
In the nightly check, colleagues choose **Skip welcome setup** before opening
direct and group chats. The full check also confirms that the former owner can
reopen a chat with a colleague after handing over ownership.

The approval test asks the free model to use a reviewed demo tool in a long chat.
It checks that Server and Gateway use the local TLS connection before either starts.
It adds earlier messages in batches and waits for the read tables to catch up.
An approval permits one use. Stop cancels even an approved call. The demo records
the request body and the saved approval identifies the gateway’s decision.

Docker Compose runs the local services. [Devbox](../devbox/README.md) prepares Kubernetes.
Server sends Gateway signed commands over loopback and personal MCP keys over mutual TLS.
[Certificate tests](key-check-certificates.ts) cover Gateway, Approver and Budget.
Offline website checks verify the slot and issue separate certificates for each service pair.
[Gateway startup](private-gateway.ts) keeps the credential and usage readers with Gateway.
It checks each remote catalogue page with the local Approver under the budget lease.
Tests use [Isolation](../../libs/isolation/README.md) to check computers in Kubernetes
and [Computers](../../libs/computers/README.md) to measure wake time after a pause.
A private socket lets the models container call the host server’s Memory tools.
[Zitadel](../../GLOSSARY.md#zitadel-sign-in-service) provides test sign-in.

</details>

## What it is responsible for

- Start and stop local services and apps with private credentials.
- Keep two spare test stacks separate from each other and the owner's stack.
- Check listener addresses, PostgreSQL TCP readiness, upload scanning and worker
  readiness before browser checks.
- Prepare test sign-in and a free provider that answers the latest message and names
  the requested model. Offline tests can read the same reply without starting a server.
- Preserve private survey and Memory keys across restarts.
- Publish the built-in personal Memory tool policy before the apps accept personal chats.
- Use the free model to recall a walking destination, look up an invoice number
  or remember a personal fact through real tool calls.
- Check the [enabled jobs](../../libs/handlers/README.md) before starting the apps.
  Apply safe background subscription changes while services are stopped.
- Run browser journeys for chat links, files and viewing, and keep screenshots and measurements.
  The free file-sharing example creates a slide deck and checks sharing a file on request.
- Check model grants through the admin screens, a member's reply and the refusal after removal.
- Check the claimed stack and protected target before private memory collection.
- Check [who owns the package](packaged.types.ts), host safety and saved settings.
  Require the free stand-in for fleet tasks and record approved host exceptions.
  Back up before updates. Restore approved images on failure. Let the operator resume an
  interrupted rollback. Refuse fleet maintenance and updates whose installed scanner
  approval cannot support rollback. Use the same defaults for installs and updates.
  Wait for read tables and event delivery, run a backup, warm sign-in and check
  computer images before reporting ready. The packaged Gateway reports a clean
  stop only after saving its last usage records. Updates copy temporary volumes
  and mounts from the installed computer template and keep each member's home.
  They check running computers are ready and restore the previous template on failure.
- Guard demo checks and test a fresh stack daily. The local consent provider uses
  separate test credentials and rejects labels containing parts of a credential.
- Schedule scanner updates for a running package on the host.

Not built yet:

- Qualify native private memory through ordinary browser checks alone.
- Enable the package's blocked database recovery and three-peer event-log options.

## Processes it handles

The [private launcher](private-services.ts) starts [Budget](../../apps/budget/README.md),
[Agent Gateway](../../apps/agent-gateway/README.md) and Approver. Only the package
requires a [separate Approver](private-approval.ts) for personal keys.

1. **A developer claims a stack.** A claim reserves one of two spare copies.
   Each copy has its own ports, data and private keys. Cleanup removes only that copy.

1. **A fresh stack starts.** Startup prepares services, sign-in and the free AI
   provider and the built-in personal Memory tool policy, then starts the apps.
   [Provider setup](provider-setup.ts) checks each saved change through
   [Protocol](../../libs/protocol/models/chat-default/src/setup.ts). A missing reply
   triggers a lookup of the original command so setup cannot repeat a paid test.
   It waits for ownership changes to finish, then checks owner permissions and website readiness before
   running the core browser journey by default. The chat check gives the assistant
   time to start its reply. A focused approval run can start
   the services first and run its browser checks after the demo is ready. The status
   command shows recovery attempts for event delivery, acknowledgements and computer
   watcher reads.

1. **A developer checks a change.** The browser signs in, finishes welcome,
   sends a message and checks
   the saved reply after reloading. Separate journeys cover files, spending,
   desktop viewing with chat access and organisation settings. The HTTP upload check
   reports a failed PDF reply as soon as it appears. The core journey finishes its browser
   checks and closes the browser before rebuilding the read tables.
   A failed check closes the browser without running further sign-out checks.
   The static website closes a failed desktop connection without interrupting other requests.

1. **An unsafe command is requested.** The launcher refuses automated coding jobs
   that try to run owner commands or use real providers. Fresh journeys use a claimed
   spare stack and the free stand-in model.

1. **The daily check runs.** A timer starts a fresh spare stack from a separate main
   checkout, runs browser checks and saves results. It removes its stack afterwards;
   if both slots are busy, it records that the run was skipped.

1. **A package checks for a fresh virus list.** The host timer runs the same
   scanner refresh as the operator. The command checks that the worktree still
   owns the install before reading its settings or changing the scanner.

## How to run or test it

The machine needs Docker, Node 22 and the cluster prepared by
[infra/devbox](../devbox/README.md). Configure the
[private owner setting](README.robot.md#private-owner-email) before starting.
From the repository root, claim a spare stack and use its returned id:

```sh
DEV_STACK_ID=$(infra/dev-stack/claim.sh) || exit 1
export DEV_STACK_ID
infra/dev-stack/up.sh --fresh
infra/dev-stack/status.sh
infra/dev-stack/down.sh
```

A fresh start replaces that stack's data and credentials. Always stop the claimed
stack when finished, including after a failure.
[README.robot.md](README.robot.md#starting-and-stopping-the-stack) explains readiness,
restart behaviour and the [wake timing check](README.robot.md#computer-wake-timing). Type checks run with
`nice -n 10 npm run typecheck:dev-stack`.

## Where to read more

- [Schedules](systemd/README.md), [journey helpers](test/README.md) and [sample files](fixtures/README.md).
- [README.robot.md](README.robot.md): settings, folders, ownership and detailed checks.
- [Local operator guide](README.robot.md#local-operator-guide): commands and recovery limits.
- [infra/package](../package/README.md): the Helm installation trial.
- [infra/nats](../nats/README.md): event-log connections.
- [infra/clamav](../clamav/README.md): upload scanning.
