# Tool registration and discovery

Read the [package guide](README.md) first. Import these checks directly
from `@opencrane/protocol-tools-installation`. Import the checked
`RegistryEntry` and `DiscoveryStatus` types from
`@opencrane/protocol-tools-installation/types`.

## Registry search and registration

[Server](../../../../apps/server/src/integrations/registry-search.ts)
uses the [query check](src/registry-query.ts) from
`@opencrane/protocol-tools-installation/registry-query`. The
`registryQuerySchema` validator accepts only one `search`
string. Reject control and format characters before trimming the term to
check its length of 2 to 80 characters. [Web](../../../../apps/web/state/tools/installation/registry-search.store.ts)
uses the same `RegistryNameLength` limits before submission. Only Server contacts
the registry.

[Registration checks](src/tool-installation.ts) run in the browser. A
`registrySearchReplySchema` result contains up to 20 entries. Each has
a name and version of 1 to 200 characters, a description of up to 500
characters and an HTTPS address of up to 2048 characters. Use
`maximumResults`, `maximumLabelLength`, `maximumDescriptionLength` and
`maximumAddressLength` from the same module when selecting public listings.

`remoteRegistrationReplySchema` needs a string `changeRef`.
`hostedRegistrationReplySchema` also needs a string `serverId`.
`hostedChangeReplySchema` accepts `applied` or `unknown` with an optional
server ID. The [package store](../../../../apps/web/state/tools/installation/hosted-install.store.ts)
requires both `applied` and a server ID before checking admission.

## Discovery

`mcpDiscoveryStatusSchema` recognises `checking`, `needs_input` and `failed`.
An inventory needs a schema digest. It can omit the server version or tool
list by leaving out the corresponding object or list. Missing definitions
are labelled for rediscovery. The [contract tests](test/tool-installation.test.ts)
cover these defaults and registration differences.
