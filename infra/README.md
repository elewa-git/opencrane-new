# Installation and development services

Choose the environment you need before starting OpenCrane. The developer setup provides spare
stacks for tests. The package combines the services for an installation.

## What it is responsible for

Prepare the host, configure the services and check how the applications work together. Keep changes
specific to a service with that service.

## Main files

- [devbox](devbox/README.md) prepares the developer machine and local cluster.
- [dev-stack](dev-stack/README.md) starts a spare stack and runs product journeys.
- [vm](vm/README.md) prepares an Ubuntu virtual machine for the package.
- [package](package/README.md) provides the Helm installation and operator checks.
- [nats](nats/README.md) configures access to the event log.
- [clamav](clamav/README.md) checks files and image content for malware.
- [odoo](odoo/README.md) provides test accounts and sales records for local integration checks.

## How it connects

The [applications](../apps/README.md) own the behaviour of each running program. The
[libraries](../libs/README.md) implement shared rules. This folder supplies the environment and
connections they need.

See the [OpenCrane guide](../README.md) for the wider context.

## How to run or test it

For a local check of the Odoo test data boundary, use Python 3. Run this from the repository root.

```sh
nice -n 10 npm run lint:fixtures
```
