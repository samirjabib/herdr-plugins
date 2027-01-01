import fcntl
import os
import pty
import re
import select
import signal
import sys
import termios
import tty

OWN = re.compile(rb"\x1b\](?:7501|9|99|777);[^\x07\x1b]*(?:\x07|\x1b\\)")
PARTIAL = re.compile(rb"\x1b(?:\](?:\d{0,4}|(?:7501|9|99|777);[^\x07\x1b]*\x1b?))?$")
LONGEST = 65536


def split(data):
    data = OWN.sub(b"", data)
    cut = PARTIAL.search(data)
    if cut and len(data) - cut.start() < LONGEST:
        return data[:cut.start()], data[cut.start():]
    return data, b""


def write(fd, data):
    while data:
        data = data[os.write(fd, data):]


def size():
    try:
        return fcntl.ioctl(0, termios.TIOCGWINSZ, b"\0" * 8)
    except OSError:
        return None


def main():
    hc = os.path.expanduser("~/.local/bin/hc")
    first = size()
    pid, master = pty.fork()
    if pid == 0:
        if first:
            fcntl.ioctl(0, termios.TIOCSWINSZ, first)
        os.execv(hc, [hc, "attach", "--history", "5000", sys.argv[1]])

    def resize(*_):
        now = size()
        if now:
            fcntl.ioctl(master, termios.TIOCSWINSZ, now)

    signal.signal(signal.SIGWINCH, resize)
    before = None
    if os.isatty(0):
        before = termios.tcgetattr(0)
        tty.setraw(0)
    inputs, held = [master, 0], b""
    try:
        while True:
            ready = select.select(inputs, [], [], 0.05 if held == b"\x1b" else None)[0]
            if not ready:
                write(1, held)
                held = b""
            if 0 in ready:
                typed = os.read(0, 65536)
                if typed:
                    write(master, typed)
                else:
                    inputs.remove(0)
            if master in ready:
                try:
                    data = os.read(master, 65536)
                except OSError:
                    data = b""
                if not data:
                    break
                shown, held = split(held + data)
                write(1, shown)
    finally:
        if before:
            termios.tcsetattr(0, termios.TCSAFLUSH, before)


main()
