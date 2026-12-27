# Hosted tool registration

[Hosted tool registration](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-hosted-registration/image-check` | [src/hosted-image-check.ts](src/hosted-image-check.ts) |
| `@opencrane/tools-hosted-registration/registration` | [src/hosted-registration.ts](src/hosted-registration.ts) |

## Contract

- `registerHosted` requires the recorded installation to match the request, including after a
  simultaneous retry. It does not treat a missing command as proof of failure.
- `hostedImageCheckHandler` matches the full event and checks the saved attempt before asking
  the scanner to claim the image.
- `recoverHostedImageChecks` checks recorded work and enqueues each missing job in the same
  transaction. Recovery does not fetch image bytes or run a scan.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/hosted/registration
nice -n 10 npx vitest run libs/tools/hosted/registration/test
```
