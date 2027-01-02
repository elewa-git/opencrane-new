/** @file Start the computer supervisor and manage the local agent processes. */
import { executorOutput } from './terminal/output/executor-output.ts';
import { terminalWriter } from './terminal/output/terminal-pipe.ts';
import { createInterface } from 'node:readline';
import type { ExecutorOutputBatch } from './terminal/output/history/terminal-output.types.ts';
import { acceptPrivateLaunch } from './private/private-launch.ts';
import { prepareTemporaryDirectory } from './terminal/display-lock.ts';
// Prepare protected homes and start the computer's separate user processes.
import {
  mkdirSync, lstatSync, openSync, closeSync, fstatSync, fchmodSync, fchownSync,
  constants, symlinkSync, rmSync, readdirSync, writeFileSync, chownSync,
  readFileSync, ftruncateSync,
} from 'node:fs';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fallbackModel, privateConfig, privateEnvironments } from './codex/codex-config.ts';
import { privateCodexLaunch } from './codex/private-codex.ts';
import { supervisorSocket } from './executor/control.ts';
import { supervisorStop } from './supervisor/supervisor-stop.ts';
import { supervisePrivateChild } from './private/private-supervisor.ts';
import { workerExecutor } from './workers/worker-executor.ts';
import type { WorkerRefusal } from './workers/worker-executor.types.ts';
import { createServer, connect, type Socket } from 'node:net';
import { startSupervisorProtection } from './supervisor/service-protection.ts';

/** Save the supervisor identity for later process checks. */
function recordSupervisorLaunch(): void
{
  const pid = process.pid;
  if (pid !== 1) {
    throw new Error('Supervisor launch identity unavailable');
  }
  const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
  const commandEnd = stat.lastIndexOf(') ');
  if (!stat.startsWith(`${pid} (`) || commandEnd < 0) {
    throw new Error('Supervisor launch identity unavailable');
  }
  const fieldsText = stat.slice(commandEnd + 2);
  const trimmedFieldsText = fieldsText.trimEnd();
  const fields = trimmedFieldsText.split(' ');
  const startTime = fields[19];
  if (!startTime || !/^[1-9][0-9]*$/u.test(startTime)) {
    throw new Error('Supervisor launch identity unavailable');
  }
  const recordPath = '/run/executor/supervisor/supervisor-identity';
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW |
    constants.O_NONBLOCK;
  const descriptor = openSync(recordPath, flags, 0o600);
  try {
    const record = fstatSync(descriptor);
    if (!record.isFile() || record.uid !== 0 || record.nlink !== 1 ||
        (record.mode & 0o777) !== 0o600) {
      throw new Error('Unsafe supervisor launch record');
    }
    // Refresh the identity kept by the Pod volume after a container restart.
    // Require PID 1 above: a concurrent second process must not replace this record.
    ftruncateSync(descriptor, 0);
    writeFileSync(descriptor, `${pid} ${startTime}\n`);
  } finally {
    closeSync(descriptor);
  }
}

/** Record the actual bridge child for lifecycle verification. */
function recordBridgeLaunch(child: ChildProcess): void
{
  const pid = child.pid;
  if (pid === undefined) {
    throw new Error('Bridge did not start');
  }
  const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
  const commandEnd = stat.lastIndexOf(') ');
  if (!stat.startsWith(`${pid} (`) || commandEnd < 0) {
    throw new Error('Bridge launch identity unavailable');
  }
  const afterCommand = stat.slice(commandEnd + 2);
  const fieldsText = afterCommand.trimEnd();
  const fields = fieldsText.split(' ');
  const startTime = fields[19];
  if (!startTime || !/^[1-9][0-9]*$/u.test(startTime)) {
    throw new Error('Bridge launch identity unavailable');
  }
  // Keep the launch identity where only the root entrypoint can replace it.
  const recordPath = '/run/executor/supervisor/bridge-identity';
  rmSync(recordPath, { force: true });
  writeFileSync(recordPath, `${pid} ${startTime}\n`, { flag: 'wx', mode: 0o600 });
}

// Resolve each child through an open parent; mutate only the checked descriptor.
/** Open and check the child directory before updating its ownership and mode. */
function directory(parent: number, name: string, uid: number, mode: number, gid = uid)
{
  const path = `/proc/self/fd/${parent}/${name}`;
  const before = lstatSync(path, { throwIfNoEntry: false });
  if (before && !before.isDirectory())
    throw new Error(`Unsafe directory: ${name}`);
  if (!before)
    mkdirSync(path, { mode: 0o700 });
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    const opened = fstatSync(fd);
    if (!opened.isDirectory() || (before && (before.dev !== opened.dev || before.ino !== opened.ino))) {
      throw new Error(`Changed directory: ${name}`);
    }
    if (opened.uid !== uid || opened.gid !== gid || (opened.mode & 0o777) !== mode) {
      fchownSync(fd, 0, 0);
      fchmodSync(fd, mode);
      fchownSync(fd, uid, gid);
    }
    return fd;
  } catch (error) { closeSync(fd); throw error; }
}
/** Require a trusted parent before preparing shared process directories. */
function trustedParent(path: string)
{
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  const st = fstatSync(fd);
  if (st.uid !== 0 || (st.mode & 0o022)) {
    closeSync(fd);
    throw new Error(`Unsafe parent: ${path}`);
  }
  return fd;
}
/** Create a separate home for a private Codex child. */
function preparePrivateHome(privateHome: string)
{
  const directories = [privateHome, `${privateHome}/codex`,
    `${privateHome}/tmp`, `${privateHome}/work`];
  for (const path of directories) {
    mkdirSync(path, { mode: 0o700 });
  }
  const configPath = `${privateHome}/codex/config.toml`;
  const environmentsPath = `${privateHome}/codex/environments.toml`;
  writeFileSync(configPath, privateConfig(process.env['MODEL'] ?? fallbackModel));
  writeFileSync(environmentsPath, privateEnvironments());
  const ownedPaths = [...directories, configPath, environmentsPath];
  // Keep the modes set at creation. Root lacks FOWNER after giving files to UID 1003.
  for (const path of ownedPaths) {
    chownSync(path, 1003, 1003);
  }
}

const ExecutorCommand = {
  Connect: 'connect',
  ConnectHost: 'connect-host',
} as const;
const executorSocket = '/run/executor/exec.sock';
const hostSocket = '/run/executor/host.sock';
const workspace = 'workspace';
const command = process.argv[2];

/** Signal a failed connection to the process that requested the executor. */
function connectionFailed(): never
{
  process.exit(1);
}

if (command === ExecutorCommand.Connect || command === ExecutorCommand.ConnectHost) {
  const address = command === ExecutorCommand.ConnectHost ? hostSocket : executorSocket;
  const socket = connect(address);
  process.stdin.pipe(socket);
  socket.pipe(process.stdout);
  socket.on('error', connectionFailed);
} else {
  process.umask(0o077);
  prepareTemporaryDirectory();
  const home = trustedParent('/home'), run = trustedParent('/run');
  const agent = directory(home, 'agent', 0, 0o755);
  for (const [name, uid] of [['codex', 1000], [workspace, 1001], ['profile', 1002]] as const) {
    closeSync(directory(agent, name, uid, name === workspace ? 0o755 : 0o700));
  }
  for (const [name, uid] of [['codex', 1000], ['tool', 1001], ['desktop', 1002]] as const) {
    closeSync(directory(home, name, uid, 0o700));
  }
  closeSync(directory(agent, 'supervisor', 0, 0o700));
  const executorDirectory = directory(run, 'executor', 0, 0o750, 1000);
  closeSync(directory(executorDirectory, 'supervisor', 0, 0o700));
  closeSync(directory(executorDirectory, 'credentials', 0, 0o750, 1000));
  closeSync(executorDirectory);
  recordSupervisorLaunch();
  await startSupervisorProtection();
  const staleControl = { force: true };
  rmSync(supervisorSocket, staleControl);
  const supervisor = supervisorStop();
  closeSync(directory(home, 'private', 0, 0o711));
  for (const name of readdirSync('/home/private')) {
    if (name.startsWith('turn-'))
      rmSync(`/home/private/${name}`, { recursive: true, force: true });
  }
  closeSync(directory(run, 'codex', 1000, 0o700));
  const web = directory(run, 'computer-web', 0, 0o755);
  closeSync(directory(web, 'requests', 1001, 0o770, 1000));
  closeSync(directory(web, 'responses', 1000, 0o755));
  closeSync(web);
  closeSync(agent);
  closeSync(home);
  closeSync(run);
  rmSync('/home/codex/.codex', { recursive: true, force: true });
  symlinkSync('/home/agent/codex', '/home/codex/.codex');
  const callerBytes = randomBytes(32);
  const caller = callerBytes.toString('hex');
  const launchBytes = randomBytes(32);
  const launchKey = launchBytes.toString('hex');
  const privateChildren = new Set<ChildProcess>();
  let privateCounter = 0;

  /** Start and supervise one private child for the authorised socket. */
  function startPrivateCodex(socket: Socket, caller: string)
  {
    const privateHome = `/home/private/turn-${++privateCounter}`;
    let child: ChildProcess | undefined;
    try {
      preparePrivateHome(privateHome);
      // Keep stderr out of Pod logs. Private turns share UID 1003.
      // Treat /tmp, /dev/shm and world-writable workspace folders as writable limits.
      // Treat workspace reads and loopback ports 8080, 8081 and 6901 as limits too.
      // Check directory protections under gVisor before claiming live isolation.
      // Require the bridge exchange before giving a child its own caller.
      const launch = privateCodexLaunch(privateHome, caller);
      child = spawn(launch.command, launch.args, launch.options);
      privateChildren.add(child);
      supervisePrivateChild(child, socket, privateHome, privateChildren);
      if (!child.stdin || !child.stdout)
        throw new Error('Missing private pipes');
      socket.pipe(child.stdin);
    } catch {
      socket.destroy();
      if (child) {
        child.stdin?.destroy();
      } else {
        rmSync(privateHome, { recursive: true, force: true });
      }
    }
  }

  const children = new Set<ChildProcess>();
  let stopping = false;
  /** Stop the supervised process when its required peer exits. */
  function stop(code: number)
  {
    if (stopping)
      return;
    stopping = true;
    for (const child of children)
      child.kill('SIGTERM');
    for (const child of privateChildren)
      child.stdin?.destroy();

    /** Give supervised processes time to release their resources before exiting. */
    function exit()
    {
      process.exit(code);
    }

    const shutdownGraceMs = 500;
    const timer = setTimeout(exit, shutdownGraceMs);
    timer.unref();
  }

  /** End the Computer when a required child fails or a launch cannot complete. */
  function childFailed()
  {
    stop(1);
  }

  /** Observe required child processes for errors or an unexpected exit. */
  function watch(child: ChildProcess, required: boolean)
  {
    /** Release the process handle and stop if this child is required. */
    function exited()
    {
      children.delete(child);
      if (required)
        childFailed();
    }

    children.add(child);
    child.on('error', childFailed);
    child.on('exit', exited);
    return child;
  }

  /** Shut down the supervised processes when the pod receives a stop signal. */
  function shutdown()
  {
    stop(0);
  }

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  for (const name of ['exec', 'host', 'private']) {
    rmSync(`/run/executor/${name}.sock`, { force: true });
  }
  for (const name of ['control', 'app']) rmSync(`/run/codex/${name}.sock`, { force: true });
  let publishOutput: ((batch: ExecutorOutputBatch, immediate?: boolean) => void) | undefined;
  /** Publish a batch of filtered executor output to the terminal. */
  function publish(batch: ExecutorOutputBatch, immediate = false)
  {
    publishOutput?.(batch, immediate);
  }
  const bridgeEnvironment = {
    PATH: process.env['PATH'], HOME: '/home/codex', GATEWAY: process.env['GATEWAY'],
    MODEL: process.env['MODEL'] ?? fallbackModel, PROXY_CALLER_TOKEN: caller,
    POD_UID: process.env['POD_UID'],
  };
  // Keep supervisor secrets in its filter without giving them to the bridge process.
  const outputEnvironment = { ...process.env, ...bridgeEnvironment };
  const output = executorOutput(publish, outputEnvironment);
  /** Provide the executor connection admitted by the supervisor. */
  function executor(args: string[])
  {
    const maximumReplyBytes = 65_536;

    /** Attach one local client after the supervisor accepts its connection. */
    function attach(socket: Socket)
    {
      if (!supervisor.admit(socket))
        return;
      const program = spawn('/usr/local/bin/tool-user', args, { stdio: ['pipe', 'pipe', 'inherit'] });
      const child = watch(program, false);
      if (!child.stdin || !child.stdout)
        throw new Error('Missing executor pipes');
      if (args.length === 0) {
        /** Reply to the caller over the active executor socket. */
        function reply(value: WorkerRefusal)
        {
          const frame = `${JSON.stringify(value)}\n`;
          if (socket.writableLength + Buffer.byteLength(frame) > maximumReplyBytes) {
            socket.destroy();
            return;
          }
          socket.write(frame);
        }
        /** Close an executor connection that sent an invalid frame. */
        function refuseFrame()
        {
          socket.destroy();
        }
        const owner = Symbol();
        const observeRequest = output.request.bind(undefined, owner);
        const observeResponse = output.response.bind(undefined, owner);
        const closeOutput = output.close.bind(undefined, owner);
        const lineOptions = { input: child.stdout };
        const lines = createInterface(lineOptions);
        lines.on('line', observeResponse);
        socket.on('close', closeOutput);
        const input = workerExecutor(reply, observeRequest);
        input.on('error', refuseFrame);
        /** Stop reading executor requests when the connection ends. */
        function closeInput()
        {
          input.destroy();
        }
        socket.on('close', closeInput);
        socket.pipe(input);
        input.pipe(child.stdin);
      } else {
        socket.pipe(child.stdin);
      }
      child.stdout.pipe(socket);
      /** Stop the client sending commands when the executor can no longer read them. */
      function disconnect()
      {
        socket.destroy();
      }

      /** Close the input pipe so the executor can stop without a signal across user IDs. */
      function closePipe()
      {
        child.stdin?.destroy();
      }

      child.stdin.on('error', disconnect);
      socket.on('error', closePipe);
      socket.on('close', closePipe);
    }

    return createServer(attach);
  }
  // Only UID 1000 can traverse this root-owned directory. No path-based socket chmod/chown.
  process.umask(0o111);
  /** Verify a private launch request on its own local connection. */
  function privateConnection(socket: Socket)
  {
    if (!supervisor.admit(socket))
      return;
    /** Start a private child after checking its caller. */
    function launch(caller: string)
    {
      if (socket.destroyed)
        return;
      startPrivateCodex(socket, caller);
    }
    /** Close a private connection that failed the launch check. */
    function refused()
    {
      socket.destroy();
    }
    const accepted = acceptPrivateLaunch(socket, launchKey);
    void accepted.then(launch, refused);
  }

  /** Start the bridge and desktop once both local executor sockets can accept work. */
  function startDesktop()
  {
    process.umask(0o077);
    // Prevent same-user processes from opening a debugger and changing trusted checks.
    const desktopArgs = ['--no-new-privs', '/usr/local/bin/node', '--disable-sigusr1',
      '--experimental-strip-types', '/app/src/desktop.ts'];
    const desktopEnvironment = { ...process.env, NODE_OPTIONS: '' };
    const desktopOptions = {
      stdio: ['inherit', 'inherit', 'inherit', 'pipe'] as ['inherit', 'inherit', 'inherit', 'pipe'],
      env: desktopEnvironment,
    };
    const desktop = spawn('/usr/bin/setpriv', desktopArgs, desktopOptions);
    supervisor.desktopStarted(desktop.pid);
    watch(desktop, true);
    const bridgeArgs = ['--disable-sigusr1', '--experimental-strip-types', '/app/src/bridge.ts'];

    const bridgeOptions = {
      uid: 1000, gid: 1000,
      stdio: ['inherit', 'inherit', 'inherit', 'pipe', 'pipe', 'pipe'] as
        ['inherit', 'inherit', 'inherit', 'pipe', 'pipe', 'pipe'],
      env: bridgeEnvironment,
    };
    const bridge = spawn('/usr/local/bin/node', bridgeArgs, bridgeOptions);
    recordBridgeLaunch(bridge);
    const terminalOutput = bridge.stdio[4];
    const terminalInput = desktop.stdio[3];
    if (!terminalOutput || !terminalInput || !('write' in terminalInput)) {
      throw new Error('Missing terminal pipe');
    }
    terminalOutput.pipe(terminalInput);
    const executorPipe = bridge.stdio.at(5);
    if (!executorPipe || !('write' in executorPipe)) {
      throw new Error('Missing output pipe');
    }
    publishOutput = terminalWriter(executorPipe);
    const launchPipe = bridge.stdio[3];
    if (!launchPipe || !('end' in launchPipe))
      throw new Error('Missing launch pipe');
    launchPipe.end(`${launchKey}\n`);
    watch(bridge, true);
  }

  /** Create the ordinary executor after the code mode host can accept requests. */
  function listenForCommands()
  {
    const commands = executor([]);
    commands.listen(executorSocket, startDesktop);
  }

  const privateOptions = { allowHalfOpen: true };
  const privateServer = createServer(privateOptions, privateConnection);
  privateServer.listen('/run/executor/private.sock');
  const host = executor(['host']);
  host.listen(hostSocket, listenForCommands);
}
