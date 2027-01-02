"""Check replies with the bridge and shell running as separate users."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import time


DIRECTORY = Path('/run/computer-web')


def write_replies():
    deadline = time.monotonic() + 10
    for index in range(3):
        requests = list((DIRECTORY / 'requests').glob('*.json'))
        while not requests:
            if time.monotonic() >= deadline:
                raise RuntimeError('The shell did not submit its request.')
            time.sleep(0.01)
            requests = list((DIRECTORY / 'requests').glob('*.json'))
        request = requests[0]
        if index < 2:
            content = ('Page ' + str(index + 1)).encode()
            encoded = base64.b64encode(content).decode()
            reply = {'result': {'status': 200, 'bytes': encoded}}
        else:
            reply = {'error': 'The organisation does not allow this domain.'}
        response = DIRECTORY / 'responses' / request.name
        temporary = response.with_suffix('.tmp')
        temporary.write_text(json.dumps(reply))
        temporary.chmod(0o644)
        temporary.rename(response)
        request.unlink()


def check_shell_replies():
    DIRECTORY.mkdir(mode=0o755)
    requests = DIRECTORY / 'requests'
    requests.mkdir()
    os.chown(requests, 1001, 1000)
    requests.chmod(0o770)
    responses = DIRECTORY / 'responses'
    responses.mkdir(mode=0o755)
    os.chown(responses, 1000, 1000)
    details = responses.stat()
    assert details.st_uid == 1000
    assert details.st_mode & 0o777 == 0o755
    bridge_command = [sys.executable, __file__, 'bridge']
    bridge = subprocess.Popen(bridge_command, user=1000, group=1000)
    shell_command = [sys.executable, '/app/src/web/opencrane-web.py',
                     '--session', 'conversation', 'https://example.com/']
    try:
        for index in range(2):
            reply = subprocess.run(shell_command, user=1001, group=1001,
                                   capture_output=True, text=True, timeout=10)
            assert reply.returncode == 0, reply.stderr
            assert reply.stdout == 'Page ' + str(index + 1), reply.stdout
        refusal = subprocess.run(shell_command, user=1001, group=1001,
                                 capture_output=True, text=True, timeout=10)
        assert refusal.returncode == 1
        assert refusal.stderr.strip() == 'The organisation does not allow this domain.'
        assert bridge.wait(timeout=10) == 0
        print('PASS: two pages and a plain refusal with separate bridge and shell users')
    finally:
        if bridge.poll() is None:
            bridge.terminate()
            bridge.wait(timeout=10)


if __name__ == '__main__':
    if len(sys.argv) > 1:
        write_replies()
    else:
        check_shell_replies()
