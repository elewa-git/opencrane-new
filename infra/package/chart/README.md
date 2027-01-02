# Local installation package

[OpenCrane](../../../README.md) › [Infrastructure](../../README.md) › [Local Helm package](../README.md) › Local installation package

**Installing an OpenCrane trial**

Prepare private settings → **Combine them with the package** → Start the programs

Installing OpenCrane means starting many programs with matching settings and storage. These
templates describe the programs, settings and storage for a local trial. They are part of
the work towards a customer installer.

## What it is responsible for

- Describes the package that Helm installs into Kubernetes.
- Can describe a PostgreSQL primary and standby with separate storage and nodes.
- Can preview encrypted database backups with a paused schedule; installation refuses.
- Can preview recovery from an exact backup and log position; installation refuses.
- Lists the required program images and names of private settings.
- Keeps public network access switched off in the default settings.
- Runs Admin API in its own Pods. Only Web can reach its private Service.
- Keeps the candidate key on the encrypted connection from Server to Gateway on Pod loopback.
- Runs [Approver](../../../apps/approver/README.md) in its own Pods for personal key checks.
  Gateway presents its own client certificate and sends only a saved reference.
  Set `approver.replicas` independently of `adminApi.replicas`.
- Pulls the approved assistant computer image before a fresh install of the apps.
- Schedules one nightly pilot backup on a separate volume with a read-only catalogue.
  The Job checks the original Gateway’s exit before reading the event log.
- Includes persistent file storage and a private virus scanner for chat attachments.
- Keeps the welcome survey, persona and Memory keys on private persistent storage.
- Lets the package replace that scanner while the other programs keep running.
- Keeps the stand-in model by default or uses a provider connected through Settings.
- Can use a restricted free stand-in in provider mode to check the same spending limits.

## Main files

| File or folder | What it does |
| --- | --- |
| `Chart.yaml` | Names the installation package and its version. |
| `scanner.conf` | Shares the fixed production scan limits with the owned scanner launcher. |
| `cluster.conf` | Keeps a tested copy of the shared authenticated NATS route configuration. |
| `values.yaml` | Lists settings that installation preparation must supply. |
| [templates](templates/README.md) | Describes the programs, storage and access rules to install. |

## How it connects

The local installation tools supply the settings, then Helm combines them with these
templates for Kubernetes to run.

The [local installation tools](../README.md) prepare settings and check the chosen
images before installation. [Helm](../../../GLOSSARY.md#helm), a package installer,
combines those settings with the templates.
[Kubernetes](../../../GLOSSARY.md#kubernetes) then runs the resulting programs.

```mermaid
flowchart LR
  package["Local installation tools"] --> chart["chart<br/>installation, files, scanner, scheduled backups and database previews"]
  package --> prepare["Preparation and checks"]
  chart --> templates["templates<br/>programs, computer image pull, private keys and scanner updates"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Provider mode chosen?"} -->|Yes| yesPath["Use a connected provider or restricted stand-in"]
  decision -->|No| noPath["Use the default stand-in model"]
```

- A stand-in replaces the AI model unless provider mode is chosen. Provider mode can also
  use a restricted free stand-in to test spending limits.
- Personal ChatGPT connections stay off unless OpenAI has approved the hosted integration.
- The nightly pilot backup is separate from the encrypted database backup and recovery
  settings. Those settings can only be previewed, and installation refuses them.
- Installation also refuses the three-server event log.

### Optional personal ChatGPT connections

Leave `models.chatGptLinkSecret` empty unless OpenAI has approved the hosted integration.
Use provider mode with the installation’s HTTPS sign-in address (`exposure.public.enabled`).
Set it to the name of a dedicated, existing Kubernetes Secret.
Put `config.json` in that Secret and set its `directory` to
`/var/lib/opencrane/chatgpt-secrets/keys`. Keep the client credentials and encryption key
out of Helm values and shared runtime settings. Restart the server Pod after a Secret change.

Only the models container mounts the configuration, read-only at
`/run/chatgpt-link/config.json`. An init container prepares the private grant directory
on the separate `chatgpt-secrets` claim. Only models uses that claim at runtime.
The chart rejects this option during restore, qualification, fleet tasks and stub runs.
Pilot backups exclude the grants. Disabling the option can remove the claim on upgrade.
Members will need to reconnect after grant storage is lost.

### Scope

Private installation credentials are prepared outside this folder. The chart refers
to them by name. With `models.mode: provider`, the owner saves the model key in
Settings. The startup permission check and the server and models containers mount its private volume;
the models mount is read-only. The server Pod stops before an update starts its replacement,
so the new models process can take the budget lock. No provider key belongs in Helm values.
Admins set monthly ceilings in Spending, in whole euro cents. The same limits apply
in `models: { mode: provider, qualification: true }`, where a local stand-in reports
token usage so Spending records a charge without an external provider request.
The optional database standby needs separately prepared credentials and a
CloudNativePG controller. It has been checked by rendering the chart, which does
not prove a running standby. An optional render also describes three private NATS
peers. It needs separate route trust and one certificate reference per peer.
The installer checks prepared certificates, eligible nodes and reviewed images first.
The shipped image still refuses this mode; the
[operator notes](../README.robot.md#three-peer-nats-rendering) explain the remaining work. File storage and virus scanning run inside the package;
the scanner needs a reviewed, current signature release before uploads are available.

## How to run or test it

Check the rendered settings with Helm available on the path. Run this from the repository root.

```sh
nice -n 10 node --experimental-strip-types --test infra/package/chart-render.test.mjs
```
