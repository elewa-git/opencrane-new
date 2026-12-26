/** @file Add timing markers only to copies of the Computer files used for a wake measurement. */

/** Stop before building a test image if the action no longer has a single location. */
function insertMarker(source: string, target: string, stage: string, replacement: string): string
{
  const start = source.indexOf(target);
  if (start === -1 || start !== source.lastIndexOf(target))
    throw new Error(`Expected one location for ${stage}`);

  const before = source.slice(0, start);
  const after = source.slice(start + target.length);
  const marker = `process.stdout.write(JSON.stringify({ latency: '${stage}', at: Date.now() }) + '\\n');`;
  return before + replacement.replace('$marker', marker) + after;
}

/** Record process readiness, health and the first text delta from the ordinary Codex session. */
function markBridge(source: string)
{
  const connected = 'initialised = true;';
  const ready = insertMarker(source, connected, 'codex_ready', connected + ' $marker');
  const listen = "server.listen(healthPort, '0.0.0.0');";
  const listening = insertMarker(ready, listen, 'process_ready',
    "server.listen(healthPort, '0.0.0.0', function processReady() { $marker });");
  const reported = 'reported = true;';
  const healthy = insertMarker(listening, reported, 'health_ready', reported + ' $marker');
  const notify = '\n  channel.notification(message);';
  const firstToken = "\n  if (message['method'] === 'item/agentMessage/delta') { $marker }";
  return insertMarker(healthy, notify, 'first_token', firstToken + notify);
}

/** Mark the first turn RPC and bridge connection in their own modules. */
export function instrumentWake(bridge: string, connection: string, socket: string)
{
  const rpc = 'const id = `bridge-${++nextRpc}`;';
  const start = "if (method === 'turn/start') { $marker }\n    ";
  const accepted = 'const credential = accepted.get(request);';
  return {
    bridge: markBridge(bridge),
    connection: insertMarker(connection, rpc, 'turn_start', start + rpc),
    socket: insertMarker(socket, accepted, 'bridge_connected', '$marker\n    ' + accepted),
  };
}
