"""Check real read-only Tk widgets on the computer's own display."""
import importlib.util
import os
import tkinter as tk

spec = importlib.util.spec_from_file_location('terminal', '/app/src/terminal/terminal-window.py')
terminal = importlib.util.module_from_spec(spec)
spec.loader.exec_module(terminal)
reader, writer = os.pipe()
root = tk.Tk()
window = terminal.TerminalWindow(root, reader)
try:
    notes = [child['text'] for child in root.winfo_children() if isinstance(child, tk.Label)]
    assert 'Some output is hidden to protect secrets.' in notes
    assert window.status['text'] == 'Waiting for your next request'
    snapshot = {'idle': False, 'commands': [{'command': 'git status •••',
                'output': '<script>literal output</script>\nLive output', 'result': 'Running'}]}
    window.render(snapshot)
    assert window.text['state'] == 'disabled'
    text = window.text.get('1.0', 'end')
    assert '$ git status •••' in text
    assert '<script>literal output</script>' in text
    assert 'Live output' in text
    assert root.title() == 'Assistant terminal: Running'
    window.text.insert('end', 'UNWANTED INPUT')
    assert 'UNWANTED INPUT' not in window.text.get('1.0', 'end')
    snapshot['commands'][0]['result'] = 'Exit 0 · 42 ms'
    snapshot['idle'] = True
    window.render(snapshot)
    assert 'Exit 0 · 42 ms' in window.text.get('1.0', 'end')
    assert window.status['text'] == 'Waiting for your next request'
    for width in [1280, 390]:
        root.geometry(f'{width}x600')
        root.update()
        assert window.text.winfo_width() <= width
        assert window.status.winfo_ismapped(), 'Keep the idle message on screen'
        status_bottom = window.status.winfo_y() + window.status.winfo_height()
        assert status_bottom <= root.winfo_height(), 'Show the whole idle message'
    print('PASS read-only terminal widgets, literal output, result and idle at both widths')
finally:
    root.destroy()
    os.close(reader)
    os.close(writer)
