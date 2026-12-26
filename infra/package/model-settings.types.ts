/** @file Identify how the installed package will reach its model service. */

/** Choose which upstream receives model traffic for this installation. */
export const PackageMode = {
  /** Keep development calls local to the bundled stand-in. */
  Stub: 'stub',
  /** Use the configured provider, or the separate stand-in during qualification. */
  Provider: 'provider',
} as const;

/** Keep the selected service and its optional sign-in reference together. */
export type PackageModels = {
  /** Choose the local stand-in or a provider configured for this installation. */
  mode: typeof PackageMode[keyof typeof PackageMode];
  /** Exercise the provider path against the separate test server. */
  qualification?: boolean;
  /** Name the private Secret that enables linking a ChatGPT account. */
  chatGptLinkSecret?: string;
};
