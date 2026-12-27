/** @file Describe the choices an operator has when rebuilding tables. */

/** Choose how a rebuild treats a difference from the live tables. */
export interface RebuildOptions {
  /** Stop with an error when the rebuilt rows differ, instead of replacing the live ones. */
  verify?: boolean;
}
