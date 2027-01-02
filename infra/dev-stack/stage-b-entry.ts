/** @file Redirect rehearsal requests before the claimed stack starts any of its services. */
import { homedir } from 'node:os';
import { registerHooks, stripTypeScriptTypes, type LoadHookContext,
  type LoadFnOutput } from 'node:module';
import { requireStageBStack } from './stage-b-guard.ts';
import { missingStageBClaim, readStageBLaunch, StageBRole } from './stage-b-launch.ts';

const root = new URL('../../', import.meta.url);
const directory = await requireStageBStack(process.env['DEV_STACK_ID'],
  process.env['STAGE_B_CLAIMED_ID'] ?? missingStageBClaim, homedir(), root.pathname.slice(0, -1));
const role = process.argv[2];
if (role !== StageBRole.Server && role !== StageBRole.Models)
  throw new Error('Rehearsal role refused');
const serverUrl = new URL('apps/server/src/main.ts', root);
const sources = await readStageBLaunch();
const { stageBNetwork } = await import('./test/stage-b-network.ts');
await stageBNetwork(directory);
const networkUrl = new URL('./test/stage-b-network.ts', import.meta.url);
const networkImport = `import { network as stageBNetwork } from ${JSON.stringify(networkUrl.href)};\n`;
/** Supply the checked modules and let Node load all other dependencies unchanged. */
function load(url: string, context: LoadHookContext,
  nextLoad: (url: string, context: LoadHookContext) => LoadFnOutput): LoadFnOutput
{
  const source = sources.get(url);
  if (source === undefined)
    return nextLoad(url, context);
  const prepared = stripTypeScriptTypes(networkImport + source);
  return { format: 'module', source: prepared, shortCircuit: true };
}
registerHooks({ load });
if (role === StageBRole.Server)
  await import(serverUrl.href);
else
  await import('./secondary-models.ts');
