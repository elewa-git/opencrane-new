/** @file Identify how the installed package will reach its model service. */

/** Keep the selected service and its optional sign-in reference together. */
export type PackageModels = {
  /** Choose the local stand-in or a provider configured for this installation. */
  mode: 'stub' | 'provider';
  /** Exercise the provider path against the separate test server. */
  qualification?: boolean;
  /** Name the private Secret that enables linking a ChatGPT account. */
  chatGptLinkSecret?: string;
};
