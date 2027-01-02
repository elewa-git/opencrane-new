/** @file Restrict protection challenges to the process roles the collector can measure. */

/** Match each abstract socket to the process identity the collector must verify. */
export const ProtectionRole = {
  /** Check Server before delivering private data. */
  ServerDelivery: 'serverDelivery',
  /** Check the bridge process that communicates with the agent. */
  Bridge: 'bridge',
  /** Check the process that manages the agent's private sessions. */
  Supervisor: 'supervisor',
  /** Check the proxy only while it holds a private tool response. */
  Proxy: 'proxy',
  /** Identify the helper used by the qualification runner. */
  CanaryHelper: 'canaryHelper',
} as const;

/** Identify the process that must prove its protection through the local socket. */
export type ServiceRole = typeof ProtectionRole[keyof typeof ProtectionRole];
