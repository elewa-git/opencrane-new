Personal OAuth accounts now refresh expired access automatically before chat turns and tool calls. A refused refresh or revoked account shows Needs your attention and Reconnect in My tools. Fresh consent returns the account to Connected. Refresh tokens remain in the existing secret store, and competing refreshes keep the newer token. Consent still works when the same reviewed tools return after a failed catalogue check. A failed personal renewal leaves other chat tools available. Personal credential reads no longer block catalogue checks for unrelated tools. Personal provider waits and credential reads no longer use the database pool needed by ordinary chat decisions.

An account whose consent supplies no refresh token offers Reconnect after expiry. Server-side renewal uses its own pool, so two waiting renewals cannot block ordinary chat and member reads. The packaged connection budget is 97 of 100.

OAuth renewal releases its database connection before calling the provider. The
packaged services now need at most 95 database connections, leaving two ordinary
connections free.
