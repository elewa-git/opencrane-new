/** @file Prove that only the settings route can change which websites assistants may visit. */
import { afterEach, beforeEach, expect, test } from 'vitest';

import { cleanup, library, ruleNames, setup, testConfig, write }
  from './test/support/dependency-repository.mjs';

beforeEach(setup);
afterEach(cleanup);

const destinationImport = "import { setDomains } from '@opencrane/computers-destinations';";
const destinationTestImport = "await import('@opencrane/computers-destinations');";
const destinationRule = 'destinations-only-in-settings-route-and-test';
const destinationTypes =
  "import type { EgressOptions } from '@opencrane/computers-destinations/types';";
const destinationTypeRule = 'destination-types-only-in-settings';

/** The settings route uses a named import and its direct test loads the same operation on demand. */
function _destinationSettings()
{
  library('admin/permissions', '@opencrane/admin-permissions');
  const entries = {
    '.': './src/allowed-websites.ts',
    './types': './src/destinations.types.ts',
  };
  library('computers/destinations', '@opencrane/computers-destinations', entries);
  write('libs/computers/destinations/src/destinations.types.ts', 'export type EgressOptions = {};');
  const implementation = "import './destinations.types.ts';\nexport const setDomains = 1;";
  write('libs/computers/destinations/src/allowed-websites.ts', implementation);
  write('libs/admin/permissions/src/egress/domains.ts', destinationImport + '\n' + destinationTypes);
  write('apps/server/test/tools/access/egress-domains.test.ts', destinationTestImport);
}

/** Check both scans against the original callers. */
function _allowsDestinationSettings()
{
  _destinationSettings();
  expect(ruleNames(['libs', 'apps'])).toEqual([]);
  expect(ruleNames(['apps'], testConfig)).toEqual([]);
}
test('allows destination settings from the original route and its test', _allowsDestinationSettings);

/** Keep the installation settings contract with the handler and its implementation. */
function _rejectOtherDestinationTypes()
{
  _destinationSettings();
  write('apps/server/src/egress/domains-copy.ts', destinationTypes);
  write('apps/server/test/egress-domains-copy.test.ts', destinationTypes);
  expect(ruleNames(['libs', 'apps/server/src'])).toEqual([destinationTypeRule]);
  expect(ruleNames(['apps/server/test'], testConfig)).toEqual([destinationTypeRule]);
}
test('rejects destination settings contracts outside the handler', _rejectOtherDestinationTypes);

/** Refuse a second route, an internal consumer and a re-export through Computers. */
function _refusesDestinationCopies()
{
  _destinationSettings();
  library('computers/main', '@opencrane/computers');
  write('apps/server/src/egress/domains-copy.ts', destinationImport);
  write('libs/computers/destinations/src/other.ts', "import './allowed-websites.ts';");
  const barrel = "export * from '@opencrane/computers-destinations';";
  write('libs/computers/main/src/index.ts', barrel);
  expect(ruleNames(['libs', 'apps'])).toEqual([destinationRule, destinationRule, destinationRule]);
}
test('refuses destination settings from any other module', _refusesDestinationCopies);

/** Keep a copy of the dynamic import out of other app tests. */
function _refusesDestinationTestCopy()
{
  _destinationSettings();
  write('apps/server/test/egress-domains-copy.test.ts', destinationTestImport);
  expect(ruleNames(['apps'], testConfig)).toEqual([destinationRule]);
}
test('refuses destination settings in copied app tests', _refusesDestinationTestCopy);
