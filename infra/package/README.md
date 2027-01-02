# Local Helm package

[OpenCrane](../../README.md) › [Infrastructure](../README.md) › Local Helm package

**Running an OpenCrane pilot**

Claim a spare test stack → **Install and check OpenCrane** → Invite members to chat

## What this is

A pilot needs sign-in, chat, files and spending limits working together before members
arrive. This package installs those parts on a local Kubernetes cluster, the system that
keeps the programs running. It also covers backups, updates and removal.

## Where it fits

Developers and operators use it to run a trial, which excludes customer installs and full
recovery of assistant computers.

```mermaid
flowchart LR
  stack["infra/dev-stack<br/>slot ownership and host timer"] --> package["infra/package<br/>Helm install, runtime defaults, log checks, update and rollback"]
  ci["GitHub packaging job<br/>approved images"] --> package
  package -->|installs apps and workers with bounded database pools| apps["Apps and assistant computers<br/>sign-in, chat, web requests and spending"]
  tailnet["Pilot users<br/>Tailscale Serve"] -->|through the loopback forwarder| apps
  package -->|starts services and refreshes the virus list| services["Private databases, event log,<br/>keys, file store and scanner"]
  apps --> models["Agent Gateway<br/>Commands, personal key checks, model and Memory calls"]
  package -->|independent replicas| admin["Admin API<br/>permission settings"]
  models ---|personal connection reference| approver["Approver<br/>independent replicas"]
  package -.-> isolation["libs/isolation<br/>computer and volume checks"]
  package -->|backup and current Memory deletions| recovery["Empty recovery install"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Updated release healthy?"} -->|Yes| yesPath["Keep the new release"]
  decision -->|No| noPath["Restore previous release if still approved"]
```

- Installation starts only after host, image and settings checks pass on the cluster
  recorded for the claimed stack.
- When spending exceeds the monthly ceiling, chat explains the limit and stops the next turn
  before it reaches the AI provider.
- Infected files and unfinished scans are refused. An overdue virus list gives members a
  warning on scanned attachments.
- Updates need a verified backup and a scanner approval with an hour left. Failed health
  checks restore the previous release while its approval is valid.
- A restore needs an empty installation. The site stays closed if keys or the current record
  of Memory deletions are missing.

<details>
<summary>Technical details</summary>

Install OpenCrane on local Kubernetes with [Helm](../../GLOSSARY.md#helm).

[Devbox](../devbox/README.md) prepares local Kubernetes. The [development stack](../dev-stack/README.md)
manages ownership. Install and check OpenCrane only on the cluster recorded for a claimed
[spare stack](../../GLOSSARY.md#slot-spare-dev-stack). The backup inventory uses
[Isolation](../../libs/isolation/README.md) to check each computer and its home volume.

</details>

## What it is responsible for

- Install approved apps, computers, core services, file storage and upload scanning.
- Check image licences, host protection, production sign-in and cluster ownership.
- Run [Admin API](../../apps/admin-api/README.md) privately. Pause every replica for backup.
- Run [Approver](../../apps/approver/README.md) separately for personal key checks.
  Ordinary tool permits still share a process with Agent Gateway.
  [Website role tests](key-check-secrets-websites.ts) prepare credentials offline only.
- Check the pilot route before switching HTTPS.
- Prepare databases, events, personal Memory calls and first-owner claims.
- Check event delivery, backup, sign-in and the shared database connection limit.
- Keep provider keys, [ChatGPT credentials](README.robot.md#optional-hosted-chatgpt-link) and custody settings private.
- Give computers short-lived access, writable storage and read-only system files.
- Refresh the scanner and update an owned pilot without losing data or sign-in.
- Back up events, databases, files and encrypted keys together.
- Restore into empty storage, applying later Memory deletions before opening reading.
- Remove only the install owned by the claimed stack, including after interruption.

The trial excludes customer installs, a live PostgreSQL standby, database backup and recovery,
image approval for a three-peer event log and full computer home recovery on mounted volumes.

## Processes it handles

1. **A developer prepares an install.** They claim a spare stack and stop its local services.
   Preparation records ownership and creates private settings in the chosen cluster.
2. **The package starts.** Host, image and settings checks run before Helm installs.
   The approved computer image must reach every eligible node. Failed pulls stop setup or update.
   Setup prepares databases, the log and a development owner or a one-time public claim.
   Workers start computers on demand. Routines stay off but removal reviews can read them.
   Setup waits for tables filled from events to catch up. After backup restarts Server,
   it opens sign-in once and checks that each eligible node has the Computer image.
   Member keys persist. [Key checks](key-check-secrets.ts) use separate identities for approval.
   Installation publishes the built-in Memory tools. Completing onboarding gives only
   the member and their own personal assistant permission to read and change their Memory.
3. **An owner connects a model provider.** In provider mode, welcome guides the owner
   to save a key, approve one paid test and switch on member chats. The default install
   uses a stand-in. In the free test, a member checks again, finishes welcome and
   sends one message. The reply survives a reload.
4. **An admin sets a monthly ceiling.** In Spending, they choose the paying group
   and enter the limit in euros. A member's reply uses that group's budget.
   Change history shows that turn's actual charge. Spending shows the total.
   If the admin lowers the ceiling below current spending,
   chat explains the limit and stops the next turn before it reaches the provider.
5. **A developer opens the website.** A local port forward connects their browser
   to the private website. Closing a desktop connection leaves other requests available.
   A missing or changed cluster target stops forwarding.
6. **A person uploads a file.** The server refuses infected files and incomplete scans.
   A member can attach a scanned file with a warning if the virus list is overdue.
7. **A host timer checks for updates twice a day.** It switches to an approved
   replacement only when it is ready. If a refresh fails, scans continue with the
   installed list. Image checks, assistant files and screenshots need a current list.
8. **A backup runs.** It stops writes and waits for the original Gateway to confirm
   it saved all usage. It captures events, databases, files and encrypted member keys.
   It checks every object has an event reference and publishes only after services restart.
   Operators keep database backups, including readable Memory search text, private.
9. **A developer restores a pilot.** An empty installation checks the backup and current
   Memory deletion evidence, returns the encrypted keys to private storage, and
   rebuilds tables and permissions, including add-on requests and personal tool choices.
   Members can read saved survey answers,
   personas, surviving facts and files. Missing keys or current deletion evidence
   keep the site closed. Workers and effects remain stopped.
10. **An operator updates a pilot.** A verified backup comes first. Approved images
   replace apps and computers with the same generated runtime defaults as fresh installs.
   Storage and sign-in stay in place. Updates check the saved release's scanner approval before publishing or changing anything.
   It needs an hour left. Scanner-only refresh does not renew it; expiry needs operator
   recovery from a verified backup into a fresh installation. Failed health checks restore
   the previous release while its scanner approval is valid. Every computer must become ready.
   Rollback can resume; fleet maintenance is refused.
11. **Check or remove an install.** Test chat, charges and refusal without sign-in.
    Follow the invite and survey. Leave chat, restart the server and try a new chat.
    Checks flag leaked keys, unreadable replies and gaps in restart logs. Errors name
    the step and keep replies private. Cleanup checks ownership before removal.

## How to run or test it

The [test commands](README.robot.md) check chart settings with Helm, tar and Git history.

For a running install, follow the [operator commands](README.robot.md) to claim a
spare stack, prepare private values, start Helm, forward the website and clean up.
That guide explains image approval, production sign-in checks and the one-time owner claim. Preparation reports a safe reason code for a missing values filename or
conflicting filename arguments. Public-address mode currently creates no public listener.
Sign-in checks save a safe failure code and step, and a screenshot with form values hidden.

Each host must have swap off or encrypted with a fresh key at each boot.
Host crash dumps must never be saved. The checks only read host settings.
The [host protection guide](README.robot.md#host-disk-protection) gives the exact
settings, commands and explicit dev-box exception. That exception cannot authorise
a remote host.

### A customer address on a prepared host

The prepared host has the package installer and a Zitadel web app registered in the
customer's organisation. The
[settings contract](README.robot.md#customer-sign-in-setup) describes its private files.

1. The [manual HTTPS guide](HTTPS.md) connects the domain to the
   host, obtains a certificate and forwards requests to the package. It uses Debian,
   Nginx and Certbot. The package does not configure these parts.
2. The sign-in app's callback and sign-out addresses match the domain exactly,
   as shown in the settings contract.
3. In a private terminal with recording disabled, setup prepares sign-in:

   ```sh
   node --experimental-strip-types infra/package/setup.ts "$PACKAGE_VALUES_FILE" \
     "$PACKAGE_PUBLIC_SETTINGS_FILE"
   ```

   Setup sets production mode, Secure cookies and the exact HTTPS callback.
   Setup prints a claim link and a separate one-time token.
   Redirected output is refused. An identical rerun keeps settings and conversations
   and prints no new token.
4. A member of the customer's organisation opens the printed `/claim` link, signs in
   and enters the token in the form. The token lasts for 24 hours and works once.
   It never belongs in a URL, a log, a saved transcript or a screenshot.

## Where to read more

- [Chart](chart/README.md) and [operator reference](README.robot.md) for settings, images and recovery.
- [Pilot operator guide](PILOT.md): prepare, check and roll back the tailnet pilot.
- [Local operator guide](README.robot.md#local-operator-guide): commands and recovery limits.
- [infra/dev-stack](../dev-stack/README.md): spare stack claims and the other local install path.
- [infra/clamav](../clamav/README.md): upload scanning.
- [Planned customer installation](../../docs/architecture/target.md): intended deployment.
