# Chat setup contracts

## Switch to managed calls

Import [the command and status checks](src/chat-default.ts) from
`@opencrane/protocol-models-chat-default` and `ProviderSwitchOnCommand`
from `@opencrane/protocol-models-chat-default/types`.
The command requires a record ID, a positive `expectedRevision` and non-negative
`expectedProviderSequence` and `expectedDrainSequence`. Extra fields are refused.
The drain reply reports whether the previous pause is active and whether
managed calls are enabled. The saved default can be null.

## Setup clients

Import the [setup checks](src/setup.ts) from
`@opencrane/protocol-models-chat-default/setup` and
[setup types](src/setup.types.ts) from `@opencrane/protocol-models-chat-default/setup.types`.
Wait for a `silo_default` row with a positive position. Direct setup also
requires the provider position from that read. Use the revision from the
saved receipt for the next request. The browser and direct setup both check
the positions before selecting a default.
