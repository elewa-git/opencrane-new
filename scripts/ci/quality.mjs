/** @file Run independent quality checks in order and retain each result when another check fails. */
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Include newly registered lint commands automatically. Contract scans need a specific project. */
export function checks(mode)
{
  if (mode === 'docs')
    return [
      'lint:docs', 'lint:readmes', 'lint:guides', 'lint:workspaces', 'lint:links', 'lint:changelog',
      'check:events',
    ];
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
  const names = [];
  for (const name of Object.keys(scripts))
  {
    if (name.startsWith('lint:') && name !== 'lint:contracts')
      names.push(name);
  }
  names.push('check:package-licences');
  if (mode === 'lint')
    return names;
  if (mode === 'strict')
    return [
      'audit:architecture', 'audit:guides', 'audit:jsdoc', 'audit:implementations',
      'audit:angular', 'audit:style-contracts', 'audit:typescript',
      'lint:web-types', 'lint:protocol-types',
    ];
  names.push('typecheck', 'check:events', 'quality:tools');
  if (mode === 'source')
    return names;
  if (mode !== 'full')
    throw new Error('Choose docs, lint, source, strict or full.');
  names.push('quality:web-build', 'quality:web-test', 'test');
  return names;
}

/** Inherit the checked-out repository and print each tool's original diagnostic in the log. */
function executeCheck(name)
{
  console.log('\nRunning ' + name);
  const env = { ...process.env };
  if (name.startsWith('lint:') && env.GITHUB_STEP_SUMMARY)
    env.QUALITY_STEP_SUMMARY = env.GITHUB_STEP_SUMMARY;
  const options = { stdio: 'inherit', env };
  return spawnSync('nice', ['-n', '10', 'npm', 'run', name], options);
}

/** A failed process, signal or missing executable must fail the final command. */
export function run(names, execute)
{
  const results = [];
  let failed = false;
  for (const name of names)
  {
    const start = performance.now();
    const result = execute(name);
    if (result.error)
      console.error(result.error);
    const seconds = (performance.now() - start) / 1000;
    const success = result.status === 0 && !result.error && !result.signal;
    if (!success)
      failed = true;
    results.push({ name, success, seconds });
  }
  return { failed, results };
}

/** Never treat checks that ran elsewhere or a manual review as a local pass. */
export function report({ results })
{
  const rows = ['## Repository checks', '', '| Command | Result | Seconds |', '| --- | --- | ---: |'];
  for (const { name, success, seconds } of results)
  {
    const label = success ? 'PASS' : 'FAIL';
    rows.push('| `' + name + '` | ' + label + ' | ' + seconds.toFixed(1) + ' |');
  }
  rows.push('', 'Only commands run here are included. Review and fresh installation tests are separate.', '');
  return rows.join('\n');
}

/** Share the same summary in a terminal and in the GitHub Actions job. */
function main()
{
  const result = run(checks(process.argv[2]), executeCheck);
  const summary = report(result);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  if (result.failed)
    process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
