"""Inspect the built filesystem before any entrypoint creates runtime state."""
from pathlib import Path

for source in Path('/expected/src').rglob('*'):
    if source.is_file():
        relative = source.relative_to('/expected/src')
        if relative.name == 'README.md' and relative != Path('prompts/README.md'):
            assert not Path('/app/src', relative).exists(), f'Developer guide in image: {relative}'
            continue
        assert Path('/app/src', relative).read_bytes() == source.read_bytes(), relative
assert Path('/app/src/prompts').stat().st_mode & 0o111 == 0o111
protection = Path('/app/libs/isolation/src')
for name in ['service-protection.ts', 'service-protection.types.ts',
             'runner-protection.ts', 'protection-failure.ts']:
    assert (protection / name).read_bytes() == Path('/expected/protection', name).read_bytes(), name
helper = Path('/scripts/private-memory-qualification/runner-protection.node')
assert helper.samefile(protection / 'runner-protection.node')
assert not Path('/app/libs/events/src/digest.ts').exists()
assert not Path('/app/node_modules/@opencrane/events-json').exists()
assert not Path('/app/node_modules/@opencrane/events').exists()
assert not Path('/app/node_modules/@opencrane/events-memory-catalogue').exists()
assert not Path('/app/libs/events/src/memory-text.ts').exists()
assert not Path('/app/node_modules/@opencrane/models').exists()
# Check the individual files reached through the exact workspace links Node follows.
for package, module in [
    ('models-routing', 'routing.ts'),
    ('computers-private-callers', 'private-callers.ts'),
    ('events-agents', 'kinds.ts'),
    ('events-computers-control', 'stop-proof.ts'),
    ('events-conversations-reports', 'native.ts'),
    ('events-conversations-reports', 'bridge-failure-reason.ts'),
    ('events-conversations-reports', 'command-activity-label.ts'),
    ('events-conversations-turns', 'fields.ts'),
    ('events-tools-calls', 'tool-call.ts'),
    ('events-tools-catalogue', 'modes.ts'),
    ('protocol-gateway', 'refusal.ts'),
    ('protocol-tools-call-status', 'frames.ts'),
    ('events-digest', 'digest.ts'),
    ('events-fields', 'fields.ts'),
    ('events-files', 'file-delivery.ts'),
    ('events-memory-text', 'memory-text.ts'),
    ('events-conversations-session', 'session-configuration.ts'),
]:
    installed = Path('/app/node_modules/@opencrane', package, 'src', module)
    expected = Path('/expected', package, module)
    assert installed.read_bytes() == expected.read_bytes(), installed
report_names = Path('/app/node_modules/@opencrane/events-conversations-reports/src/computer-report-type.ts')
json_reader = Path('/app/node_modules/@opencrane/protocol-json/src/message-json.ts')
assert report_names.read_bytes() == Path('/expected/computer-report-type.ts').read_bytes()
assert json_reader.read_bytes() == Path('/expected/message-json.ts').read_bytes()
assert not Path('/app/libs/events/src/file-delivery.ts').exists()
assert not Path('/app/libs/events-files/src/file-events.ts').exists()
recall_receipt = Path('/app/libs/events-memory-recall/src/recall-receipt.ts')
assert recall_receipt.read_bytes() == Path('/expected/recall-receipt.ts').read_bytes()
memory_server_id = Path('/app/libs/events-memory-recall/src/memory-server-id.ts')
assert memory_server_id.read_bytes() == Path('/expected/memory-server-id.ts').read_bytes()
session_types = Path('/app/libs/events-conversations-session/src/session-configuration.types.ts')
assert session_types.read_bytes() == Path('/expected/session-configuration.types.ts').read_bytes()
print('PASS: computer source, model routing and tool report checks match this checkout')

for root in ['/opt', '/usr', '/tmp', '/app', '/spike']:
    assert not list(Path(root).rglob('__pycache__')), root
for path in ['/tmp/node-compile-cache', '/home/codex/caller', '/home/codex/tokens.json',
             '/home/desktop/credentials.json', '/spike/probe.mjs', '/lifecycle', '/desktop',
             '/usr/local/bin/npm', '/root/.npm', '/tmp/npm', '/tmp/collect-licences.py',
             '/app/test', '/fixture', '/usr/local/bin/private-fault', '/tmp/private-fault.c']:
    assert not Path(path).exists(), path
for name in ['/usr/local/bin/opencrane-web', '/usr/local/bin/node', '/usr/local/bin/tool-user', '/usr/bin/setpriv',
             '/app/src/entrypoint.ts', '/app/src/desktop.ts', '/usr/local/libexec/codex-code-mode-host',
             '/spike/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex-code-mode-host']:
    path = Path(name).resolve(strict=True)
    for part in [path, *path.parents]:
        st = part.stat()
        assert st.st_uid == 0 and not st.st_mode & 0o022, part
web_command = Path('/usr/local/bin/opencrane-web')
assert web_command.resolve(strict=True) == Path('/app/src/web/opencrane-web.py')
assert web_command.stat().st_mode & 0o111 == 0o111
assert Path('/workspace').is_symlink()
assert Path('/workspace').readlink() == Path('/home/agent/workspace')
print('PASS: no bytecode/compile caches, build tools, fixtures or runtime credentials; root execution paths are root-owned and not group/world-writable')
