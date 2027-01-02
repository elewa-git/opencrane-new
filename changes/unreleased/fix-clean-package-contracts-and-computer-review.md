- Update the WebSocket library used by Server and Computer to 8.23.4 to fix the
  security issues reported by the dependency audit.
- Record the reviewed Computer image, its licence notices and the results of fresh,
  resumed and private sessions.
- Use shared event names and permission decisions when checking chat access, sending
  requests, recording spending and rebuilding history. Keep existing saved data readable.
- Preserve the original failure if a history read and its cleanup both fail.
