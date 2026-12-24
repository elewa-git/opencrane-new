/** @file Restrict protection challenges to the process roles the collector can measure. */

/** Identify the process that must prove its protection through the local socket. */
export type ServiceRole = 'serverDelivery' | 'bridge' | 'supervisor' | 'proxy' |
  'canaryHelper';
