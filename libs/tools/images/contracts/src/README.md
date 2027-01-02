# Image worker callback

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool images](../../README.md) › [Hosted image scan contract](../README.md) › Image worker callback

**Publishing a hosted tool**

Load the saved attempt → **Validate the scan settings** → Run the image checks

The queue handler and image worker must describe a scan in the same way. They share one
definition of the saved attempt, the result and the settings. The same definition sets the
limits used when reading an image or checking its signature.

## What it is responsible for

Keep the queue handler and the worker on the same function signature.

## Main files

Use [scan.types.ts](scan.types.ts) for the saved attempt, worker callbacks,
optional cancellation signal, result and the command Ops runs for each local check. Use [settings.ts](settings.ts)
to validate the operator file, the saved attempt and the list of image layers.
It also supplies the file limits and refusal reasons used when checking a signature
or reading a local image. The [input reader](../../inputs/README.md) and
[malware client](../../malware/README.md) both check the private scanner
address with `isScannerEndpoint` before reading credentials. The licence and vulnerability checks share
a [Syft](../../licences/README.md) version and process limits here.
[settings.types.ts](settings.types.ts) derives both types from those checks.

## How it connects

The catalogue handler gives the worker an event store, and the local readers use the same
limits and refusal reasons.

The [Catalogue handler](../../../hosted/registration/src/hosted-image-check.ts)
passes an [event store](../../../../event-store/main/src/jetstream.ts) to
the [worker](../../../../../infra/clamav/image-worker.d.mts). The settings
validator accepts only the [platforms](../../../../events/tools/registration/src/platform.ts)
supported by tool registration. See the
[package guide](../README.md) for the call sequence.

### Business logic

```mermaid
flowchart TD
  decision{"Is the scanner address valid?"} -->|Yes| yesPath["Continue to the credentials"]
  decision -->|No| noPath["Refuse the settings"]
```

- Only platforms supported by tool registration are accepted.
- The private scanner's address is checked before any credentials are read.

<details>
<summary>Technical details</summary>

The [scan type](scan.types.ts) describes one check of a tool image.

</details>

## How to run or test it

Run the check from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/tools/images/contracts -w libs/tools/catalogue
```
