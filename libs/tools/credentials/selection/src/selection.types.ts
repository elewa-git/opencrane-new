/** @file Describe how a turn can request renewal of a member's selected account. */
/** Renew the selected profile when due. The caller still checks tool access. */
export type PreparePersonalOAuth = (userId: string, serverId: string) => Promise<void>;
