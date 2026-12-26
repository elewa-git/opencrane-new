/** @file Identify the services that can still change the event log during a pilot backup or restore. */

/** Stop all permission setters and remember how many replicas the operator was running. */
export const permissionSetter = 'admin-api';

/** Stop the public writer first so restore can later reopen just its read-only listener. */
export const eventWriters = ['server', permissionSetter, 'worker-dispatcher'] as const;
