# Private gateway tests

A computer with a permit must reach the relay only while the port is open.

## What it is responsible for

Check the ports Agent Gateway opens under the budget lease. The
[Models tests](../../../libs/models/main/test/egress-relay.test.ts) check
single use, loss of access, expiry and failed startup.

## Main files

[Usage reports](commands/README.md) check the destination, port, TLS protocol
and refusal of untrusted amounts before a request leaves the Gateway.
[Credential tests](credentials/README.md) use real service certificates on
the private listener and check the reader that dispatch receives.

[Website listener tests](permissions/README.md) check that a partial configuration
cannot open a socket or contact another installation.

[Private HTTP](private-http.test.ts) checks that shutdown waits for a saved night to finish.
A failed handler must send an empty error reply or interrupt a partial response.
The test also runs each command on the private port with just four functions.
The command test needs no writer, account details or verification keys.
A separate test checks that both HTTP commands and HTTPS key checks
bind only to loopback. It uses disposable certificates.
[Installation](discovery/README.md) checks that the listener also owns discovery and stops polling.
[Launch checks](launch.test.ts) prevent an unreviewed binary from receiving
a configuration file. [Startup checks](gateway-start.test.ts) exercise both
ports, keep provider details out of errors and simulate a failed final usage write.
[The listener test](relay-listener.test.ts) opens a local connection,
checks where the listener accepted it and tries again after shutdown.
It also checks recovery failures and saves one receipt for a cancelled relay
or a port that failed to open.
[The tool test](tool-listener.test.ts) checks that the gateway refuses a call
without a permit and keeps the signing keys and approval routes off this port.
It also checks which settings reach Approver when sign-in renewal is available,
when only the metadata reader is installed and when there is no personal account service.
It checks which operations the launcher gives the receiver and verifies that
a second listener cannot use the port until the first one closes.

## How it connects

The [listener](../src/relay-listener.ts) uses a temporary TCP
port on the local machine. The startup cases use a temporary directory and
a local NATS fixture. They need no external provider or credentials.

## How to run or test it

Run from the repository root on a host that permits local TCP connections.
Startup checks also need the [gateway binary](../../../spikes/s0-2-gateway/scripts/fetch-tools.sh).

```sh
nice -n 10 npx vitest run apps/agent-gateway/test
```
