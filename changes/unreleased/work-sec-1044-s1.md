The server's write routes are now checked together for outsider requests that
succeed or add events. The test discovers routes from Fastify, including routes
declared inside plugins. Route registration is shared with server startup without
changing request behaviour.
