# Event log settings

[OpenCrane](../../README.md) › [Infrastructure](../README.md) › Event log settings

**Saving changes in OpenCrane**

Member sends a message → **Save it in the event log** → Update tables and start jobs

## What this is

When someone sends a message or joins an organisation, OpenCrane needs a lasting record of
it. That record is the event log, kept by a program called NATS. These settings encrypt its
connections and decide which programs may read or add entries.

## Where it fits

The server saves changes through these connections, and background workers read them to
update tables and start jobs.

This is infrastructure loaded by [infra/dev-stack](../dev-stack/README.md).
The back end saves events; workers read them to build tables and run background jobs.
Workers that save a result use the same command identity as the server.
Only [isolated tests](../../tests/fixtures/nats-network/test/fixture/README.md) give Budget
its own writer and an operator a separate key to create or restore the event log.

```mermaid
flowchart LR
  infra["infra<br/>infrastructure"] --> settings["infra/nats<br/>connection rules"]
  infra --> stack["infra/dev-stack<br/>local OpenCrane"]
  stack -->|loads settings| settings
  settings -->|configures| nats["NATS JetStream<br/>event log"]
  nats <-->|copies events over TLS| peers["NATS peers<br/>other event copies"]
  server["apps/server<br/>back end and setup"] -->|saves events and checks peer readiness| nats
  ops["apps/ops<br/>background workers"] -->|reads and saves| nats
```

### Business logic

- In the standard settings, only the command key may add events. The server and the workers
  that save results share it.
- Isolated tests can also give the spending service its own writing key and an operator a
  separate key to create or restore the log.
- Table-building workers can read events, while the dispatcher can confirm that work was
  delivered.
- Assistant computers and the AI gateway have no access to the event log.
- Servers that copy events must prove their identity with a separate set of certificates.
  Three servers can then keep three copies of each event.
- The three-server settings have been tested with temporary processes. Packaged
  installation, storage placement and recovery after losing a machine still need live
  checks.

<details>
<summary>Technical details</summary>

OpenCrane saves every change, such as a member joining or a message being sent, in
one shared record called the [event log](../../GLOSSARY.md#event-log-event-store).
[NATS](../../GLOSSARY.md#nats) keeps this record and passes new entries to background
programs. This folder holds its settings for encrypted connections and limited access.

</details>

## What it is responsible for

- Turns on JetStream, the part of NATS that stores events.
- Encrypts connections and checks each program's certificate, a digital ID card.
- Gives programs separate keys with limited rights. The command key, used by the
  server and reactions that save results, is the only one that may add events.
- Lets table-building workers read events and lets the dispatcher confirm delivery.
- Keeps assistant computers and the AI gateway out of the event log.
- Checks certificates and names when NATS servers connect to copy events.
  These connections use a separate certificate issuer from ordinary clients.
- Lets setup check peer readiness with the command key through one read service.
- Loads public keys when NATS starts. The settings file holds no private keys.

## Processes it handles

1. **The server saves a change.** It connects with the command key and adds an event
   to the log. This identity can also read events and manage the log's readers.
   The setup job uses it to check that enough peers are ready before creating the log.
2. **Workers update data or run jobs.** Table-building workers read events to update
   PostgreSQL. The dispatcher confirms delivery as it hands events to background jobs.
3. **A computer tries to connect.** Its identity has no event log access, so it
   cannot read or write events.
4. **NATS servers copy events.** Each server checks the other server’s certificate
   and route name before accepting its connection. Three servers can then keep
   three copies of each event.

## How to run or test it

The development stack loads these settings when it starts NATS. Security tests
start real NATS servers and check that each key can do only its own job.
The separate cluster settings are tested with disposable processes. Packaged
installation, storage placement and recovery after node loss still need live checks.

```sh
infra/dev-stack/up.sh
nice -n 10 npm test -- libs/event-store/nats/identity/test/security.test.ts
```

## Where to read more

- [NATS settings](nats.conf): connection and account rules.
- [Cluster settings](cluster.conf): authenticated connections between three servers.
- [README.robot.md](README.robot.md): cluster settings and test limits.
- [infra/dev-stack](../dev-stack/README.md): the local NATS service.
- [Read tables](../../GLOSSARY.md#read-table-projection): how workers build data from events.
- [Dispatcher](../../GLOSSARY.md#dispatcher): how background work starts.
- [Why NATS JetStream holds the event log](../../docs/adr/0001-event-store-nats-jetstream.md).
