/** @file Describe the reasons Server may give when a member cannot connect a tool. */
import type { PersonalConnectionReason as reasons } from './personal-connection-failure.ts';

/** Derive the accepted refusal reasons from the values sent to the browser. */
export type PersonalConnectionReason =
  typeof reasons[keyof typeof reasons];
