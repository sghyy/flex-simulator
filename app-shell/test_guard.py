"""Drive the full MSI UI in a disposable Windows CI session."""
import ctypes as c
from ctypes import wintypes as w
import os
from pathlib import Path
import subprocess
import sys
import time

if os.environ.get('FLEX_CI_HOST') != 'github-hosted':
    raise SystemExit('Requires a disposable Windows runner')
user = c.WinDLL('user32')
log = Path(sys.argv[1]).with_suffix('.log')
proc = subprocess.Popen(['msiexec.exe','/i',sys.argv[1],'/qf','/norestart','/L*v',str(log)])
count = 0
end = time.monotonic()+65

@c.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
def visit(hwnd, unused):
    global count
    pid = w.DWORD()
    user.GetWindowThreadProcessId(w.HWND(hwnd), c.byref(pid))
    if pid.value == proc.pid and user.IsWindowVisible(w.HWND(hwnd)):
        title = c.create_unicode_buffer(256)
        user.GetWindowTextW(w.HWND(hwnd),title,256)
        if title.value == 'Flex Simulator (1926)':
            count += 1
            user.PostMessageW(w.HWND(hwnd), 0x111, 1, 0)  # WM_COMMAND IDOK
        elif 'Flex Simulator' in title.value:
            user.PostMessageW(w.HWND(hwnd), 0x10, 0, 0)  # Close final cancellation page
    return True

while proc.poll() is None and time.monotonic()<end:
    user.EnumWindows(visit,0)
    time.sleep(0.3)
if proc.returncode != 1602 or count != 1:
    for line in log.read_text('utf-16',errors='replace').splitlines():
        if any(x in line for x in ('EmitErrors','1926','EmbeddedUI','returning','Return value 3')):
            print(line[:240].encode('ascii','replace').decode())
    raise SystemExit(f'Expected one error and MSI user exit, got {count}, {proc.returncode}')
print('Three different backup errors -> one notice and Windows Installer cancellation')
