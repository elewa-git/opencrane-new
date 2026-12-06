import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const templateUrl = new URL('../../apps/computer/sandbox-template.json', import.meta.url);
const template = JSON.parse(readFileSync(templateUrl, 'utf8'));
const rendered = execFileSync(process.execPath,
  ['infra/dev-stack/computer-admission.mjs', 'admission-test', '--render'], { encoding: 'utf8' });
const policies = JSON.parse(rendered);
function isPodPolicy(item) {
  return item.kind === 'ValidatingAdmissionPolicy' && item.metadata.name.endsWith('-pod');
}
const policy = policies.items.find(isPodPolicy);
function isVolumeCondition(validation) {
  return validation.expression.startsWith('size(variables.p.volumes)');
}
const volumeCondition = policy.spec.validations.find(isVolumeCondition).expression;

function admitsVolumes(pod) {
  // Translate only the volume condition's CEL collection and presence syntax.
  const collectionExpression = volumeCondition.replace('size(variables.p.volumes)',
    'variables.p.volumes.length');
  const everyExpression = collectionExpression.replace('volumes.all(v,', 'volumes.every(v =>');
  const presenceExpression = everyExpression.replaceAll(/has\((v\.[\w.]+)\)/gu,
    '($1 !== undefined)');
  const context = { variables: { p: pod }, object: { metadata: { name: 'computer-test' } } };
  return runInNewContext(presenceExpression, context);
}

function acceptsTemplate() {
  assert.equal(admitsVolumes(template.spec.podTemplate.spec), true);
}

function refusesChangedLimits() {
  for (const volume of template.spec.podTemplate.spec.volumes) {
    if (volume.emptyDir.medium !== 'Memory') {
      continue;
    }
    const pod = structuredClone(template.spec.podTemplate.spec);
    function hasName(candidate) {
      return candidate.name === volume.name;
    }
    const changedVolume = pod.volumes.find(hasName);
    changedVolume.emptyDir.sizeLimit = '32Mi';
    assert.equal(admitsVolumes(pod), false, volume.name);
  }
}

test('the generated volume rule accepts the real template pod', acceptsTemplate);
test('the generated volume rule refuses a different limit for each memory folder',
  refusesChangedLimits);
