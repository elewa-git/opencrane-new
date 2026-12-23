/** Renew the selected profile when due. The caller still checks tool access. */
export type PreparePersonalOAuth = (userId: string, serverId: string) => Promise<void>;
