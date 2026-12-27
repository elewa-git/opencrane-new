# Programs in the local installation

This folder describes what the local OpenCrane installation runs and how its parts
reach each other. It includes the website, back end, background workers and the
services they need. Helm fills in the chosen settings before installation.
The database normally runs as one container. The optional primary and standby description needs CloudNativePG,
a PostgreSQL controller installed separately. Rendering checks this description;
a running standby has not yet been tested. A backup preview describes encrypted base
backups and the write-ahead log, which PostgreSQL uses to recover changes.
Its schedule stays paused, and installation refuses until the remaining checks are ready.
A separate preview describes recovery into fresh storage from one named backup and
an exact log position. It keeps the existing database users and emits no backup schedule.

## What it is responsible for

- Starts the apps, database, saved event log and permissions service.
- Schedules one pilot backup of events, databases and files, with a private catalogue.
- Holds a new installation empty for restore, then opens verified reading with effects stopped.
- Runs persistent file storage and an authenticated scanner with a private ClamAV listener.
- Keeps the old scanner available while a new scanner Pod becomes ready.
- Describes an optional database standby with its own storage on another node.
- Gives background workers the settings and access needed for their jobs.
- Prepares storage, database setup and the first owner.
- Prepares private key folders before the server and workers start.
- Describes assistant computers and limits their network connections.
- Refuses public network access, missing private setting names and unpinned images.

## Main files

| File | What it does |
| --- | --- |
| `files.yaml` | Runs MinIO and the scanner, and supplies the checked list of scanner hashes. |
| `admin-api.yaml` | Runs the permission setter with its own replica count and accepts traffic only from Web. |
| `approver.yaml` | Checks personal connection references for Gateway with read-only access to events and permissions. |
| `apps.yaml` | Runs the website, Server, Agent Gateway and permissions service. |
| `_runtime.tpl` | Sets private command ports and TLS mounts. Hides the old Approver address on upgrade. |
| `workers.yaml` | Runs background jobs and connects gateway preparation to content storage. |
| `model-qualification.yaml` | Runs the separate free provider for restricted package checks. |
| `provider-secrets.yaml` | Keeps provider keys on private persistent storage when selected. |
| `member-keys.yaml` | Gives the survey and Memory separate persistent key volumes. |
| `data.yaml` | Describes the database, optional backup and recovery settings, event log and saved storage. |
| `pilot-backup.yaml` | Watches for Gateway shutdown, saves encrypted member keys and lists checked backups. |
| `backup.yaml` | Describes one paused database backup schedule for preview only. |
| `_backup.tpl` | Checks local storage addresses and existing private-setting references. |
| `_recovery.tpl` | Requires one exact recovery source, backup and log position. |
| `nats-cluster.yaml` | Renders three private event-log peers with separate storage and certificates. |
| `services.yaml` | Gives programs private addresses. Keeps commands and approvals inside the Server Pod. |
| `bootstrap.yaml` | Sets up initial data and the access needed by setup and workers. |
| `computer.yaml` | Describes assistant computers, their settings and network limits. |
| `computer-image-pull.yaml` | Pulls the approved computer image onto the planned nodes before Helm installs or updates the apps. |
| `computer-exec.yaml` | Lets the dispatcher run commands only in assistant computer pods. |
| `guard.yaml` | Keeps custody and keyring settings private and reserves the unmounted approval Secrets. |

## How it connects

The [chart](../README.md) supplies these templates to
[Helm](../../../../GLOSSARY.md#helm), the Kubernetes package installer.
The [installation tools](../../README.md) prepare the private settings and reviewed
images first. The setup job runs [bootstrap.ts](../../bootstrap.ts); workers run
[worker.mjs](../../worker.mjs).

```mermaid
flowchart LR
  chart["Local installation chart"] --> templates["templates<br/>programs, install and update image pull, keys, storage and backups"]
  chart --> values["values.yaml<br/>installation settings"]
  values --> templates
```

The setup job and its private file mounts appear in both the default and three-peer render.
Restore mode omits that job and holds app replicas until the restore checks pass.
The installer checks prepared certificates, eligible nodes and image compatibility
before admitting three peers. The shipped image still refuses this mode. The [operator notes](../../README.robot.md#three-peer-nats-rendering)
explain its settings and the live checks still needed.

## How to run or test it

The rendering tests use Helm to inspect the Kubernetes resources without installing them. Run this
from the repository root.

```sh
nice -n 10 node --experimental-strip-types --test infra/package/chart-render.test.mjs
```
