import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modelRuntimeSettings } from './model-settings.ts';
import { chartValues, renderedResources } from './chart-render-fixture.mjs';

function carriesGeneratedModelSettingsWithoutChangingBootstrap() {
  const values = chartValues();
  const original = renderedResources(values);
  const modelMode = { mode: 'stub' };
  const settings = modelRuntimeSettings(modelMode);
  settings['NEXT_REQUIRED_MODEL_SETTING'] = 'new-release-default';
  values.models = { mode: 'stub' };
  values.runtimeSettings = settings;
  const updated = renderedResources(values, ['--is-upgrade']);
  const containers = updated.get('Deployment/server').spec.template.spec.containers;
  function isModels(container) {
    return container.name === 'models';
  }
  const models = containers.find(isModels);
  const environment = {};
  for (const setting of models.env) {
    environment[setting.name] = setting.value;
  }
  for (const [name, value] of Object.entries(settings)) {
    assert.equal(environment[name], value, `Render the release's model setting ${name}`);
  }
  const runtimeSource = [{ secretRef: { name: values.secrets.runtime } }];
  assert.deepEqual(models.envFrom, runtimeSource);
  assert.deepEqual(updated.get('Job/bootstrap'), original.get('Job/bootstrap'));
}

test('the update carries all generated model settings and keeps the finished bootstrap Job unchanged',
  carriesGeneratedModelSettingsWithoutChangingBootstrap);
