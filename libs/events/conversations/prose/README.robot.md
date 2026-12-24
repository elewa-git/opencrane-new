# Conversation text rules

## Values

Import `conversationProseSchema` and `readConversationProse` from
`@opencrane/events-conversations-prose`. The [text check](src/prose.ts)
accepts strings from zero to 1,048,576 Unicode code points. It uses
[the storage check](../../fields/src/storage-safe-text.ts) to reject
NUL and unpaired surrogates. It leaves whitespace unchanged.

## Saved records

The reader takes an object containing an `utterance` string and returns
that string. Extra fields are ignored. A missing, oversized or invalid
utterance fails validation. The caller must still check the event type,
its other fields and permission to read the conversation.
