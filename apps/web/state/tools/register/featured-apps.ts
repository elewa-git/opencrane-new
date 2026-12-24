/** @file Match featured app shortcuts and logos to the tools available to a member. */

import type { MyTool } from '@opencrane/protocol';

const names = ['Microsoft 365', 'Odoo', 'Google Workspace', 'Slack', 'Notion', 'GitHub', 'Linear'];
const suites = [
  {
    names: ['microsoft365', 'office365', 'm365'],
    logo: 'microsoft',
    products: new Map([
      ['outlook', 'outlook'], ['microsoftoutlook', 'outlook'],
      ['teams', 'teams'], ['microsoftteams', 'teams'],
      ['onedrive', 'onedrive'], ['microsoftonedrive', 'onedrive'],
      ['sharepoint', 'sharepoint'], ['microsoftsharepoint', 'sharepoint'],
    ]),
    searches: [],
  },
  {
    names: ['googleworkspace', 'gsuite'],
    logo: 'google',
    products: new Map([
      ['gmail', 'gmail'], ['googledrive', 'drive'], ['googlecalendar', 'google-calendar'],
    ]),
    searches: ['drive', 'calendar'],
  },
];
const logos = new Map([
  ['slack', 'slack'], ['notion', 'notion'], ['github', 'github'], ['linear', 'linear'],
]);
const odooProducts = new Map([
  ['odoosales', 'odoo-sales'], ['odooaccounting', 'odoo-accounting'],
]);

/** Match app names regardless of capitalisation, spaces or hyphens. */
function compact(value: string): string {
  return value.toLocaleLowerCase('en-GB').replace(/[\s-]+/gu, '');
}

// A business name such as Voodoo must not suppress the Odoo request.
/** Recognise Odoo products and versioned names without matching the middle of another word. */
function isOdoo(name: string, key: string): boolean {
  return odooProducts.has(key) || /(?:^|[^\p{L}\p{N}])odoo(?!\p{L})/iu.test(name);
}

// Use only bundled artwork. A server name can be a search match without identifying a brand.
/** Prefer a known product mark and leave unknown names to the component’s letter fallback. */
export function appLogo(name: string): string | undefined {
  const key = compact(name);
  for (const suite of suites) {
    if (suite.names.includes(key)) return suite.logo;
    const product = suite.products.get(key);
    if (product) return product;
  }
  if (isOdoo(name, key)) return odooProducts.get(key) ?? 'odoo';
  return logos.get(key);
}

// Expand search terms only. Each result keeps its own name, server id and access.
/** Let someone find a suite through a familiar product name and a product through its suite. */
export function appMatches(name: string, search: string): boolean {
  const query = compact(search);
  const app = compact(name);
  if (query === 'odoo') return isOdoo(name, app);
  if (app.includes(query)) return true;
  for (const suite of suites) {
    if (suite.names.includes(app)) {
      const terms = [...suite.names, ...suite.products.keys(), ...suite.searches];
      for (const term of terms) {
        if (term.startsWith(query)) return true;
      }
    }
    if (suite.names.includes(query) && suite.products.has(app)) return true;
  }
  return false;
}

/** Keep the same shortcuts visible whether a member can open an app or needs to request it. */
export function featuredApps(tools: MyTool[]) {
  /** Mark a shortcut as available only when it matches one of this member’s tools. */
  function shortcut(name: string) {
    /** Use the same name rules for availability and the results shown after selection. */
    function matches(tool: MyTool): boolean {
      return appMatches(tool.name, name);
    }
    return { name, found: tools.some(matches) };
  }
  return names.map(shortcut);
}
