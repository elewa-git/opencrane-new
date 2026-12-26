# Private onboarding records

## Event names and writers

Import `OnboardingEventType` and the [welcome names](src/onboarding.ts) from
`@opencrane/events-agents-onboarding/names`. Only `EventSource.Ops` with
`PrincipalKind.System` and `welcomeCompletionPrincipal` can confirm completion.
Member changes require `EventSource.Server` and the matching human principal.

## Survey checks

Import [answer choices](src/survey-choices.ts) from `@opencrane/events-agents-onboarding/choices`.
Protocol reads the saved step numbers, tones, reply lengths, suggested tasks and
revision modes here without loading the encrypted record checks.

`onboarding.survey_step_saved`, `onboarding.survey_restarted`, `onboarding.survey_skipped`,
`onboarding.persona_revised` and `onboarding.persona_approved` use `personal-<memberId>`
(wire `ev.personal.<memberId>`). Strict version-1 schemas require the matching human
principal, command id and `opencrane-server` source. The full event limit is 16,384 bytes.
Saved steps require `ciphertextDigest`, a lower-case 64-hex SHA-256 of the base64-decoded
ciphertext bytes, including the nonce and authentication tag. Parsing recomputes it
without keys and refuses missing, malformed or mismatched values. `keyId` is unchanged.
Use `surveyAnswersSchema` from `@opencrane/events-agents-onboarding` when saving and reopening answers.
It checks four typed steps, UTF-8 text up to 4,096 bytes,
name/pronouns up to 200/100 characters, 16 distinct groups/tasks and the fixed style/task ids.
It refuses controls and lone surrogates through the [Memory text check](../../memory/text/README.robot.md).

## Persona changes

Persona revisions carry the next positive revision number, survey generation,
`persona-v1` renderer version, generate/replace mode, `encrypted` bytes,
`encryptedDigest` and `keyRef`. Their digest check hashes the encrypted bytes.
The whole replacement must fit 4,096 UTF-8 bytes.
Approval stores only the chosen revision number and event id, bound to the member
and current survey generation. The server checks the current candidate and personal
stream position before appending it.
Survey and persona text stay data. See the
[accepted design](../../../../docs/specs/phase-4/p4-18-account-persona-welcome.md).

## Welcome records

`onboarding.welcome_started` stores `welcome-v1`, one welcome id, the survey
generation, assigned or no-assistant variant, assignment status and the approved
persona reference when assigned. `onboarding.welcome_answer_recorded` stores
one ordered step id and encrypted answer. The schema checks the encrypted-byte
digest without opening a key. Both events require the matching member, personal
subject, human principal, server source and command id. Neither means completion.
`onboarding.welcome_archive_set` stores an archive choice for the current
generation and requires the member’s personal subject and principal.

`onboarding.completed` also asks `seed-model-grants` to save personal Memory
read and write grants. `personalMemoryCatalogue` shares the bundled Recall, Remember,
Correct and Forget definitions and their review details. The catalogue carries a five-minute check.
`isMemoryPolicyInstallation` checks the installation source, system principal and
Memory stream. It does not grant fact access.

`onboarding.completed` uses the `onboarding-completion` system principal and
`opencrane-ops` source. It stores the original final answer id, frozen welcome
reference, script version, variant and fixed confirmation reference. It carries
no answer text or key. `complete-welcome` subscribes to the answer event.

## Verification

The [survey examples](../../../../tests/events/people/test/survey.test.ts)
check the member, identity, command and answer limits. The [parser checks](../../../../tests/events/registry/test/security-rules.test.ts)
exercise the saved shape. The [HTTP tests](../../../../apps/server/test/survey/survey-http.test.ts)
cover the member's route and the saved welcome answer.
