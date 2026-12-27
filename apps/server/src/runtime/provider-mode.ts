/** @file Select the same packaged provider mode for public chat and private account linking. */

const packageProviderEnabled = '1';

/** Require managed providers and dedicated grant storage only on a packaged installation. */
export function usesPackagedProvider(environment: NodeJS.ProcessEnv): boolean
{
  return environment['PACKAGE_PROVIDER_MODE'] === packageProviderEnabled;
}
