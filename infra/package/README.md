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

- Install approved apps, computers, core services, file storage and upload scanning.
- Check image licences, host protection, production sign-in and cluster ownership.
- Keep listeners private and check the pilot route before switching HTTPS.
- Prepare databases, the event log, sign-in settings and first-owner claims.
- Wait for events, run a backup and check sign-in before reporting ready.
- Keep member encryption keys and model provider credentials on private storage.
- Give computers short-lived access, writable storage and read-only system files.
- Refresh the scanner and update an owned pilot without losing data or sign-in.
- Back up events, databases, files and encrypted keys together.
- Restore into empty storage, applying later Memory deletions before opening reading.
- Remove only the install owned by the claimed stack, including after interruption.

Not built yet:

- Install on a customer's system.
- Enable the optional PostgreSQL standby, database backup and recovery previews.
- Admit the three-peer event-log option with the shipped image review.
- Restore retained computer homes onto live mounted volumes or prove full recovery.

## Processes it handles

1. **A developer prepares an install.** They claim a spare stack and stop its local services.
   Preparation records ownership and creates private settings in the chosen cluster.
2. **The package starts.** Host, image and settings checks run before Helm installs.
   The separately released computer image must match its approved template and reach
   every eligible node; failed pulls stop installation or update. Setup prepares the
   databases, event log and development owner;
   public-address mode waits for a signed-in person to claim with a one-time token.
   Workers start computers when needed. Routine read tables support removal reviews;
   routine execution stays off. Readiness checks events, backup, sign-in and images.
   Survey, persona and Memory keys survive restarts on private storage.
   The Memory worker uses its keys to build the list of saved facts.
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
   to the private website. Closing a desktop connection leaves other requests available.
   A missing or changed cluster target stops forwarding.
6. **A person uploads a file.** The server scans it before saving and sending it
   to the assistant. Infected files and files without a verified scan stay unavailable.
7. **A host timer refreshes the scanner each day.** It starts the latest approved
   scanner beside the running one, then switches when the replacement is ready.
   It reports the serving image or why the refresh stopped. The 24-hour limit still applies.
8. **A backup runs.** It stops writes and saves matching events, databases, files and
   encrypted member keys. It checks that every saved object has an event reference.
   The backup becomes available only after services restart successfully.
   Operators keep database backups, including readable Memory search text, private.
9. **A developer restores a pilot.** An empty installation checks the backup and current
   Memory deletion evidence, returns the encrypted keys to private storage, and
   rebuilds tables and permissions, including add-on requests and personal tool choices.
   Members can read saved survey answers,
   personas, surviving facts and files. Missing keys or current deletion evidence
   keep the site closed. Workers and effects remain stopped.
10. **An operator updates a pilot.** A verified backup comes first. Approved images
   replace the apps and computers while storage and sign-in stay in place.
   Every computer must become ready. A failed health check restores the previous
   release while its scanner approval remains valid. Interrupted rollback can resume.
   Fleet tasks cannot update or roll back the pilot.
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

### A customer address on a prepared host

The host already has the package installer and a registered Zitadel web app in the
customer's organisation. Its private files identify the app, credential and organisation.
The [settings contract](README.robot.md#customer-sign-in-setup) describes these files.

1. The domain's DNS record points to the host's public address.
2. The host has a certificate for that domain. Its HTTPS proxy forwards the website,
   `/auth`, `/api` and WebSocket requests to the package. The proxy and certificate
   are set up by hand. The package does not create them.
3. In a private terminal with recording disabled, the setup command prepares sign-in:

   ```sh
   node --experimental-strip-types infra/package/setup.ts "$PACKAGE_VALUES_FILE" \
     "$PACKAGE_PUBLIC_SETTINGS_FILE"
   ```

   The command sets production mode, Secure cookies and the exact HTTPS callback.
   The existing host installer consumes these files during package preparation and
   installation. The command prints a claim link and a separate one-time token.
   Redirected output is refused. An identical rerun keeps the settings and credentials;
   it does not print another token or change stored conversations or credentials.
4. A member of the customer's organisation opens the printed `/claim` link, signs in
   and enters the token in the form. The token lasts for 24 hours and works once.
   It never belongs in a URL, a log, a saved transcript or a screenshot.

## Where to read more

- [README.robot.md](README.robot.md): settings, folders, image review and recovery contracts.
- [Pilot operator guide](PILOT.md): prepare, check and roll back the tailnet pilot.
- [Local operator guide](README.robot.md#local-operator-guide): commands and recovery limits.
- [infra/dev-stack](../dev-stack/README.md): spare stack claims and the other local install path.
- [infra/clamav](../clamav/README.md): upload scanning.
- [Planned customer installation](../../docs/architecture/target.md): intended deployment.
