import production from './.dependency-cruiser.cjs';

const { options } = production;

/** Apply the same approval and personal choice restrictions to separate app test folders. */
function _checksToolAccess(rule)
{
  return rule.name === 'approval-requests-only-in-chat-route' ||
    rule.name === 'personal-tool-choices-only-in-route-and-tests';
}

const toolAccess = production.forbidden.filter(_checksToolAccess);

export default {
  forbidden: [{
    name: 'tests-do-not-import-other-app-source',
    severity: 'error',
    from: { path: '^apps/([^/]+)/(test/|.*\\.(test|spec)\\.ts$)' },
    to: { path: '^apps/[^/]+/(src|state)/', pathNot: '^apps/$1/(src|state)/' },
  }, ...toolAccess],
  options,
};
