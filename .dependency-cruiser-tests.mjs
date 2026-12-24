import production from './.dependency-cruiser.cjs';

const { options } = production;

/** Apply the same restrictions on sensitive operations to separate app test folders. */
function _checksRestrictedOperations(rule)
{
  return rule.name === 'approval-requests-only-in-chat-route' ||
    rule.name === 'destinations-only-in-settings-route-and-test' ||
    rule.name === 'tool-explanation-only-in-checked-route' ||
    rule.name === 'personal-tool-choices-only-in-route-and-tests';
}

const restrictedOperations = production.forbidden.filter(_checksRestrictedOperations);

export default {
  forbidden: [{
    name: 'tests-do-not-import-other-app-source',
    severity: 'error',
    from: { path: '^apps/([^/]+)/(test/|.*\\.(test|spec)\\.ts$)' },
    to: { path: '^apps/[^/]+/(src|state)/', pathNot: '^apps/$1/(src|state)/' },
  }, ...restrictedOperations],
  options,
};
