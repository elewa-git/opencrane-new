# Onboarding keys

## Registration and replay

`@opencrane/secrets-onboarding/personal` exports `personalKeyHandler`. Ops registers
`prepare-personal-key` when `PERSONAL_KEY_DIRECTORY` is set. The
[worker settings](../../../apps/ops/README.robot.md) describe when to enable
or backfill this job. The packaged installation leaves it off.

Validate the event and member subject. Ask People for the current role with
a ten-second deadline. Skip a member who has left. A current member can have
a key without a personal assistant. Call `conversationKeys.provision` for
the event's silo and `personal:<memberId>`. Repeated delivery must leave
the first key in place. This worker appends no events.
