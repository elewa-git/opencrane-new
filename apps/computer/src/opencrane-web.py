#!/opt/python/bin/python
"""Fetch HTTPS through the computer's supervised gateway connection."""
import argparse
import base64
import json
import os
from pathlib import Path
import sys
import time
import uuid


def fetch_page(directory=Path('/run/computer-web')):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--session', required=True)
    parser.add_argument('--output')
    parser.add_argument('url')
    args = parser.parse_args()
    name = str(uuid.uuid4()) + '.json'
    request_path = directory / 'requests' / name
    temporary_path = request_path.with_suffix('.tmp')
    response_path = directory / 'responses' / name
    request = {'conversation': args.session, 'url': args.url}
    descriptor = os.open(temporary_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
    os.fchmod(descriptor, 0o644)
    with os.fdopen(descriptor, 'w') as stream:
        json.dump(request, stream)
    temporary_path.rename(request_path)
    deadline = time.monotonic() + 35
    while not response_path.exists():
        if time.monotonic() >= deadline:
            raise RuntimeError('The organisation’s gateway did not reply in time.')
        time.sleep(0.05)
    try:
        response = json.loads(response_path.read_text())
    finally:
        response_path.unlink(missing_ok=True)
    if 'error' in response:
        raise RuntimeError(response['error'])
    result = response['result']
    if result['status'] >= 400:
        raise RuntimeError('The website returned HTTP ' + str(result['status']) + '.')
    content = base64.b64decode(result['bytes'], validate=True)
    if args.output:
        Path(args.output).write_bytes(content)
        print('Saved ' + str(len(content)) + ' bytes to ' + args.output)
    else:
        sys.stdout.buffer.write(content)


if __name__ == '__main__':
    try:
        fetch_page()
    except (OSError, ValueError, RuntimeError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
