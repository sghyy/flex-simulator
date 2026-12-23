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
user = c.WinDLL('user32', use_last_error=True)
user.GetDlgItem.restype = w.HWND
user.PostMessageW.argtypes = [w.HWND,w.UINT,w.WPARAM,w.LPARAM]
log = Path(sys.argv[1]).with_suffix('.log')
proc = subprocess.Popen(['msiexec.exe','/i',sys.argv[1],'/qf','/norestart','/L*v',str(log)])
count = 0
seen = set()
end = time.monotonic()+30

@c.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
def finish(hwnd, unused):
    label = c.create_unicode_buffer(256)
    user.GetWindowTextW(w.HWND(hwnd),label,256)
    if user.IsWindowVisible(w.HWND(hwnd)) and user.IsWindowEnabled(w.HWND(hwnd)):
        if hwnd not in seen:
            print('Final control:',ascii(label.value))
            seen.add(hwnd)
        if label.value.replace('&','').startswith(('完成','Finish')):
            user.PostMessageW(hwnd, 0xf5, 0, 0)  # BM_CLICK
    return True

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
        fresh = hwnd not in seen
        if fresh:
            print('MSI dialog:',pid.value,ascii(title.value))
            seen.add(hwnd)
        # Windows can run the embedded UI in a different msiexec host.
        # This exact caption is exclusive to the guard on the clean CI VM.
        if title.value == 'Flex Simulator (1926)':
            if fresh:
                count += 1
            ok = user.GetDlgItem(w.HWND(hwnd), 1)
            sent = user.PostMessageW(ok, 0xf5, 0, 0) if ok else user.PostMessageW(hwnd, 0x10, 0, 0)
            if not sent and fresh:
                print('Button delivery error',c.get_last_error())
            if not fresh:
                user.PostMessageW(hwnd, 0x10, 0, 0)
        elif count and pid.value == proc.pid:
            user.EnumChildWindows(w.HWND(hwnd),finish,0)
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
