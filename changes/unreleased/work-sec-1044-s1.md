The server's write-route test now requires an access refusal (401 or 403) and an
unchanged event log for each covered outsider request. It fills required body fields
from Fastify's JSON schema so body validation cannot hide a missing access check.
Commented exclusions name requests this fixture cannot cover. The test discovers
routes from Fastify, including routes declared inside plugins. Route registration
is shared with server startup without changing request behaviour.
