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
seen = set()
end = time.monotonic()+30

@c.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
def visit(hwnd, unused):
    global count
    pid = w.DWORD()
    user.GetWindowThreadProcessId(w.HWND(hwnd), c.byref(pid))
    if user.IsWindowVisible(w.HWND(hwnd)):
        title = c.create_unicode_buffer(256)
        user.GetWindowTextW(w.HWND(hwnd),title,256)
        if 'Flex Simulator' not in title.value:
            return True
        if hwnd not in seen:
            print('MSI dialog:',pid.value,ascii(title.value))
            seen.add(hwnd)
        # Windows can run the embedded UI in a different msiexec host.
        # This exact caption is exclusive to the guard on the clean CI VM.
        if title.value == 'Flex Simulator (1926)':
            count += 1
            user.PostMessageW(w.HWND(hwnd), 0x111, 1, 0)  # WM_COMMAND IDOK
        elif count and pid.value == proc.pid:
            user.PostMessageW(w.HWND(hwnd), 0x10, 0, 0)  # Close final cancellation page
    return True

while proc.poll() is None and time.monotonic()<end:
    user.EnumWindows(visit,0)
    time.sleep(0.3)
if proc.returncode != 1602 or count != 1:
    lines = log.read_text('utf-16',errors='replace').splitlines()
    for line in lines[-35:]:
        if 'Property(' not in line:
            print(line[:240].encode('ascii','replace').decode())
    raise SystemExit(f'Expected one error and MSI user exit, got {count}, {proc.returncode}')
print('Three different backup errors -> one notice and Windows Installer cancellation')
