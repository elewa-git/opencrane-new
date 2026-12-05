# Local Helm package

## What this is

This package installs OpenCrane on a developer's local Kubernetes system.
It uses [Helm](../../GLOSSARY.md#helm) to install the apps and services together.
Developers use it to check the approach intended for customer installations.

## Where it fits

This package belongs to infrastructure, beside
[infra/dev-stack](../dev-stack/README.md) and [infra/devbox](../devbox/README.md).
It runs only in a claimed [spare stack](../../GLOSSARY.md#slot-spare-dev-stack).
The development stack manages ownership; this package installs and checks the product
in the recorded Kubernetes cluster.

```mermaid
flowchart LR
  stack["infra/dev-stack<br/>slot ownership and host timer"] --> package["infra/package<br/>Helm install, update and rollback"]
  ci["GitHub packaging job<br/>approved images"] --> package
  package -->|installs apps, read-table workers and computer volumes| apps["Apps and assistant computers<br/>sign-in, chat, web requests and spending"]
  tailnet["Pilot users<br/>Tailscale Serve"] -->|through the loopback forwarder| apps
  package -->|starts services, warms the install and refreshes the scanner| services["Private databases, event log,<br/>keys, file store and scanner"]
  apps --> models["Model gateway"]
  package -->|backup and current Memory deletions| recovery["Empty recovery install"]
```

## What it is responsible for

- Install the apps, core services, file store and private upload scanner together.
- Replace the scanner with a newer approved virus list while the install runs.
- Require reviewed images, matching source and accepted runtime licences.
- Refuse unsafe host swap and crash dumps before Helm runs on any target node.
- Check production sign-in before installation. Only the server reads its credential.
- Keep package listeners private and check the demo route and listening process before switching pilot HTTPS.
- Check ownership and the recorded cluster before installation, forwarding or cleanup.
- Prepare databases, the event log and development sign-in.
- Wait for events to be applied, test a backup and open sign-in before reporting ready.
- Let the first person claim ownership with a one-time token in public-address mode.
- Choose the stand-in model or private storage for a provider connected in Settings.
- Keep the encryption keys for the welcome survey, persona and Memory on private storage.
- Set the installation's public organisation name.
- Give computers the private gateway address, short-lived passes and writable web storage.
  Keep their root filesystem read-only.
- Save scheduled backups of events, databases, uploaded files and encrypted member keys together.
- Restore one complete pilot backup into empty storage and keep later Memory deletions.
  Open authenticated reading only after current deletion evidence has passed its checks.
- Update an owned pilot release and keep its storage and sign-in.
- Remove only the install owned by the claimed stack, including after interruption.

Not built yet:

- Install on a customer's system.
- Enable the optional PostgreSQL standby, database backup and recovery previews.
- Admit the three-peer event-log option with the shipped image review.
- Restore retained computer homes onto live mounted volumes or prove full recovery.

## Processes it handles

1. **A developer prepares an install.** They claim a spare stack and stop its ordinary
   local services. Preparation records ownership and creates private settings for
   the package in the chosen cluster.
2. **The package starts.** Host, image and settings checks run before Helm installs anything.
   The computer image is released separately from the website and server. Its
   package pin must match the released computer template. On install and update,
   Helm pulls the approved assistant computer image onto each
   node that can run computers before it installs the apps. A failed pull stops the
   install or update. A setup job prepares the databases and event log. Private development installs
   create the test owner; public-address mode waits for a signed-in person to claim
   ownership with a one-time token. Workers start an assistant's computer when needed.
   Every install keeps routine read tables current so an admin can review a removal.
   This does not turn on routine execution.
   Before reporting ready, it waits for tables filled from events to catch up and for event delivery.
   It runs one nightly backup, opens sign-in once and checks the computer image on every eligible node.
   The server keeps survey, persona and Memory keys across restarts. The Memory
   worker reads its keys to build the list of saved facts.
3. **An owner connects a model provider.** With `models.mode: provider`, they save
   its key in Settings, run the quoted test, select the chat model and switch on.
   Members can then get real replies. The default install keeps the stand-in.
   Fleet tasks can use provider mode with the restricted free stand-in.
4. **An admin sets a monthly ceiling.** In Spending, they choose the paying group
   and enter the limit in whole euro cents. A member's reply uses that group's budget.
   Change history shows that turn's reservation and charge. Spending shows the total.
   If the admin lowers the ceiling below current spending,
   chat explains the limit and stops the next turn before it reaches the provider.
5. **A developer opens the website.** A local port forward connects their browser
   to the private website. The website tells the browser how long it keeps idle
   HTTP connections open. It opens a fresh connection to the server for each
   HTTP request it forwards. A closed desktop connection leaves other requests available.
   A missing or changed cluster target stops forwarding.
6. **A person uploads a file.** The server scans it before saving and sending it
   to the assistant. Infected files and files without a verified scan stay unavailable.
7. **A host timer refreshes the scanner each day.** The operator installs the
   timer for the running package. It checks the latest scanner image approved on
   `main` and starts it alongside the old one. The old
   scanner stays available while the replacement gets ready. The command reports
   which image is serving or why the refresh stopped. The 24-hour limit still applies.
8. **A backup runs.** The job stops writes, drains read tables and saves matching
   events, databases and files. It waits for the read tables to catch up and checks
   that saved events account for every stored file. It checks that writers stayed
   stopped before services restart. It publishes the backup only after the stopped
   services are ready again; a failed restart keeps maintenance active.
   It encrypts the survey, persona and Memory keys with a separate backup key.
   Operators keep readable Memory search text from the database backup in private storage.
9. **A developer restores a pilot.** An empty installation checks the backup and current
   Memory deletion evidence, returns the encrypted keys to private storage, and
   rebuilds tables and permissions, including add-on requests and personal tool choices.
   Members can read saved survey answers,
   personas, surviving facts and files. Missing keys or current deletion evidence
   keep the site closed. Workers and effects remain stopped.
10. **An operator updates a pilot.** A new verified backup comes first. The approved
   images replace the running images. Existing computers receive the current temporary
   volumes and mounts, then restart with their saved home files.
   Warm-up runs again before the update reports ready. A failed warm-up reports its step.
   A computer that cannot become ready fails the update. A failed health check restores
   the previous images, volumes and mounts while their scanner approval is valid.
   An operator can resume an interrupted rollback using the saved update record.
   New computer homes are kept. Fleet tasks cannot run either command.
   An older pilot is updated before its scanner timer is installed.
   An expired scanner can be replaced when its other approval checks pass and the
   update brings a fresh scanner and the required file mount. Storage and sign-in stay in place.
11. **A developer checks or removes an install.** Fresh checks verify chat, spending
   and unauthenticated refusal; cleanup checks ownership before removing a package.
   Provider journeys name failed steps and expected conditions, and refuse unreadable
   replies or leaked keys without exposing failure details.

## How to run or test it

The [test commands](README.robot.md) cover chart settings and rendered Kubernetes files.
They use Helm, tar and the original chart in Git history.

For a running install, follow the [operator commands](README.robot.md) to claim a
spare stack, prepare private values, start Helm, forward the website and clean up.
That guide also explains image approval, production sign-in checks and the one-time
owner claim. Preparation reports a safe reason code for a missing values filename or
conflicting filename arguments. Public-address mode currently creates no public listener.
Sign-in checks save a safe failure code and step, and a screenshot with form values hidden.

Each host must have swap off or encrypted with a fresh key at each boot.
Host crash dumps must never be saved. The checks only read host settings.
The [host protection guide](README.robot.md#host-disk-protection) gives the exact
settings, commands and explicit dev-box exception. That exception cannot authorise
a remote host.

## Where to read more

- [README.robot.md](README.robot.md): settings, folders, image review and recovery contracts.
- [Pilot operator guide](PILOT.md): prepare, check and roll back the tailnet pilot.
- [Local operator guide](README.robot.md#local-operator-guide): commands and recovery limits.
- [infra/dev-stack](../dev-stack/README.md): spare stack claims and the other local install path.
- [infra/clamav](../clamav/README.md): upload scanning.
- [Planned customer installation](../../docs/architecture/target.md): intended deployment.
