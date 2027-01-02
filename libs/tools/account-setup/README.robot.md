# Account setup reference

## Startup and lifetime

[Server](../../../apps/server/src/main.ts) calls
`@opencrane/tools-account-setup/open` only with a configured
`CONNECTION_CUSTODY_FILE`. `openAccountSetup` calls
[the file loader](../../secrets/main/src/custody/connection-custody-file.ts) once.
Preserve its missing-file result and failure behaviour. Do not open a listener,
read an active generation or call a provider during setup.

## Operations

`AccountSetup.key` has only a bound `stage`. The same operation belongs to
`consent`, which also receives `prepareAttempt`, `readAttempt`, `recover`
and `claimSend`. [Server](../../../apps/server/src/runtime/account-settings.ts)
also uses `@opencrane/tools-account-setup/consent` when supplied services
come from a test installation. It selects the profile lock and verifier separately.

`renewal` closes over the mounted store. Server supplies the original event
clock, three bound event operations, the database lock, the access binding
and the provider configuration reader. The local rehearsal may supply its
test network. [Renewal](../accounts/README.robot.md#personal-renewal) selects
the operations it needs to replace, retire or recover a generation.

## Limits

Server receives no `readAccessMaterial`, `readRefreshMaterial` or
`readRevocationMaterial`. The dependency rule
`server-does-not-open-the-credential-store` rejects direct imports of either
store constructor in Server source. This is an application boundary inside
one process. Mounts, storage permissions, deployment and key transport stay unchanged.
