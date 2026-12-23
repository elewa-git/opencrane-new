import production from './.dependency-cruiser.cjs';

const { options } = production;

export default {
  forbidden: [{
    name: 'tests-do-not-import-other-app-source',
    severity: 'error',
    from: { path: '^apps/([^/]+)/(test/|.*\\.(test|spec)\\.ts$)' },
    to: { path: '^apps/[^/]+/(src|state)/', pathNot: '^apps/$1/(src|state)/' },
  }],
  options,
};
