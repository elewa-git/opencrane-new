# Conversation history

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Conversation history

**Working out what has happened in a conversation from its recorded events**

Record each chat event → **Replay the events in order** → Use the result to reply, report or stop

A member may reconnect, retry a message or press Stop while the assistant is working. OpenCrane
needs one reliable account of the conversation so that each of these is handled from the same
facts.

## Where it fits

The server asks for this history when it handles chat, memory and routine work. It uses the
answer to decide whether a turn can start, what a report should resume from and what needs to
stop.

## Packages

- [Conversation history summary](summary/README.md)
- [Visible Conversation History](public/README.md)
- [Turn history and replies](replies/README.md)
