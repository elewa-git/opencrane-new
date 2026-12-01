"""Show the assistant's terminal without accepting keyboard or pointer input."""
import json
import os
import sys
import tkinter as tk
from tkinter.scrolledtext import ScrolledText


class TerminalWindow:
    def __init__(self, root, source):
        self.root = root
        self.source = source
        self.pending = b''
        self.screen_size = None
        root.configure(background='#111923')
        root.geometry('800x600+0+0')
        root.attributes('-fullscreen', True)
        heading = tk.Label(root, text='Assistant terminal · Read-only',
                           background='#111923', foreground='#eef4fa',
                           font=('sans-serif', 18, 'bold'), anchor='w')
        heading.pack(fill='x', padx=18, pady=(16, 4))
        note = tk.Label(root, text='Output is shown as the assistant sees it.',
                        background='#111923', foreground='#b6c6d9',
                        font=('sans-serif', 12), anchor='w')
        note.pack(fill='x', padx=18, pady=(0, 10))
        # Reserve room for the status when the desktop is short.
        self.text = ScrolledText(root, height=1, wrap='char', background='#111923',
                                 foreground='#eef4fa', font=('monospace', 14),
                                 borderwidth=0, highlightthickness=0,
                                 state='disabled', cursor='arrow', takefocus=False)
        self.text.pack(fill='both', expand=True, padx=18)
        self.status = tk.Label(root, background='#253548', foreground='#eef4fa',
                               font=('sans-serif', 14), anchor='w', padx=18, pady=12)
        self.status.pack(fill='x')
        initial_snapshot = {'commands': [], 'idle': True}
        self.render(initial_snapshot)
        os.set_blocking(source, False)
        root.after(100, self.poll)

    def render(self, snapshot):
        lines = []
        for command in snapshot['commands']:
            lines.extend([f"$ {command['command']}", command['output'], command['result'], ''])
        text = '\n'.join(lines)
        near_end = self.text.yview()[1] >= 0.95
        self.text.configure(state='normal')
        self.text.delete('1.0', 'end')
        self.text.insert('1.0', text)
        self.text.configure(state='disabled')
        if near_end:
            self.text.see('end')
        status = 'The assistant is running a command'
        title = 'Assistant terminal: Running'
        if snapshot['idle']:
            status = 'Waiting for your next request'
            title = 'Assistant terminal: Idle'
        self.status.configure(text=status)
        self.root.title(title)

    def poll(self):
        screen_size = (self.root.winfo_screenwidth(), self.root.winfo_screenheight())
        if screen_size != self.screen_size:
            self.root.geometry(f'{screen_size[0]}x{screen_size[1]}+0+0')
            self.screen_size = screen_size
        try:
            chunk = os.read(self.source, 262144)
        except BlockingIOError:
            chunk = None
        if chunk == b'':
            self.status.configure(text='Waiting for the computer to reconnect')
            return
        if chunk:
            self.pending += chunk
            frames = self.pending.split(b'\n')
            self.pending = frames.pop()
            if frames:
                # Render the newest complete screen, without delaying assistant work.
                self.render(json.loads(frames[-1]))
        self.root.after(100, self.poll)


if __name__ == '__main__':
    window = tk.Tk()
    TerminalWindow(window, sys.stdin.fileno())
    window.mainloop()
