# Public assistant operations

Server and Ops depend on `@opencrane/agents`. Its [entry point](src/index.ts)
only re-exports the following named bindings. The package starts no process
and has no settings or credentials.

## Setup operations

- [Personal onboarding](../personal/onboarding/README.robot.md) describes
  the survey, revision, approval, welcome, archive and recovery operations.
  Use `requirePersonalWelcome` before the first personal message and handle
  `WelcomeRequired` as a request to finish onboarding.
  [Onboarding exports](../personal/onboarding/src/index.ts) list the individual names.
- [Shared assistants](../shared/README.robot.md) defines `createSharedAssistant`.

## Verification

Use the [caller tests](README.md#how-to-run-or-test-it) to exercise both packages
through their public names. Neither package imports this one.
