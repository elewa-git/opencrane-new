# OAuth Tool Accounts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool accounts](../README.md) › OAuth Tool Accounts

**Connecting and maintaining external tool accounts through OAuth sign-in**

Operator configures a tool server → **Run OAuth sign-in and account lifecycle** → Server and gateway use connected accounts

External tools require third-party sign-in before OpenCrane can link them to a member or
company account. Grouping these libraries keeps operator configuration, browser sign-in, token
exchanges and account lifecycle checks aligned so unreviewed servers or invalid replies cannot
attach to a profile.

## Where it fits

Server startup, personal OAuth routes, personal connection setup, company OAuth flows and Agent
Gateway personal dispatch call into this group. They use its results to route browser
callbacks, complete account connections and enforce operator rules during tool dispatch.

## Packages

- [OAuth Settings and Callback Path](settings/README.md)
- [OAuth Sign-In Attempts and Callbacks](start/README.md)
- [OAuth Provider Transport and Redirects](provider/README.md)
- [OAuth Identity Verification](identity/README.md)
- [Personal OAuth consent](consent/README.md)
- [Personal OAuth context](context/README.md)
- [Personal OAuth renewal](renewal/README.md)
- [Retained OAuth access tokens](retention/README.md)
- [Personal OAuth revocation](revocation/README.md)
