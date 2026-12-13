import type { MyTool } from '@opencrane/protocol';

const names = ['Microsoft 365', 'Odoo', 'Google Workspace', 'Slack', 'Notion', 'GitHub', 'Linear'];
const suites = [
  { names: ['microsoft365', 'office365', 'm365'],
    products: ['outlook', 'teams', 'onedrive', 'sharepoint', 'microsoftoutlook',
      'microsoftteams', 'microsoftonedrive', 'microsoftsharepoint'],
    searches: [] },
  { names: ['googleworkspace', 'gsuite'],
    products: ['gmail', 'googledrive', 'googlecalendar'],
    searches: ['drive', 'calendar'] },
];

function compact(value: string) {
  return value.toLocaleLowerCase('en-GB').replace(/[\s-]+/gu, '');
}

// Expand search terms only. Each result keeps its own name, server id and access.
export function appMatches(name: string, search: string): boolean {
  const query = compact(search);
  const app = compact(name);
  // A business name such as Voodoo must not suppress the Odoo request.
  if (query === 'odoo') return /(?:^|[^\p{L}\p{N}])odoo(?!\p{L})/iu.test(name);
  if (app.includes(query)) return true;
  for (const suite of suites) {
    if (suite.names.includes(app)) {
      const terms = [...suite.names, ...suite.products, ...suite.searches];
      for (const term of terms) {
        if (term.startsWith(query)) return true;
      }
    }
    if (suite.names.includes(query) && suite.products.includes(app)) return true;
  }
  return false;
}

export function featuredApps(tools: MyTool[]) {
  function shortcut(name: string) {
    function matches(tool: MyTool) {
      return appMatches(tool.name, name);
    }
    return { name, found: tools.some(matches) };
  }
  return names.map(shortcut);
}
