"""A single incremental offline reader. It exits when the theme host exits."""
import ctypes
from ctypes import wintypes as w
from pathlib import Path
import sys, threading
sys.path.insert(0, str(Path(__file__).resolve().parent))
import stats

def main(parent, folder):
    k = ctypes.WinDLL('kernel32', use_last_error=True)
    k.OpenProcess.argtypes=[w.DWORD,w.BOOL,w.DWORD]
    k.OpenProcess.restype=w.HANDLE
    k.WaitForSingleObject.argtypes=[w.HANDLE, w.DWORD]
    k.CloseHandle.argtypes=[w.HANDLE]
    handle = k.OpenProcess(0x100000, False, parent)
    if not handle:
        return
    stop=threading.Event()
    t=threading.Thread(target=stats.main,args=(['--cache',folder,'--watch'],stop),daemon=True)
    try:
        t.start()
        while t.is_alive() and k.WaitForSingleObject(handle,3000)==258:
            pass
    finally:
        stop.set()
        t.join(2.5)
        k.CloseHandle(handle)

if __name__=='__main__':
    main(int(sys.argv[1]),sys.argv[2])
