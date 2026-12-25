"""A line in the nightly log at each step on the memory in use, so a run that fails for lack of it shows why.

Windows refuses memory once what it has promised to all programs reaches its limit, RAM and page file
together, whatever is really in use. On 25 Dec 2026 Europe's scoring ended that way with nothing else open,
and the log could not say what held the rest. Windows only; a no-op elsewhere.
"""
from __future__ import annotations

import ctypes
import shutil
import subprocess
import sys

GB = 2 ** 30
NEARLY_FULL = 0.85      # of the limit: from here on the biggest programs are named too
PROGRAMS = """
$all = Get-Process
$all | Group-Object Name | ForEach-Object {
  [pscustomobject]@{ Name = $_.Name; GB = ($_.Group | Measure-Object PagedMemorySize64 -Sum).Sum / 1GB }
} | Sort-Object GB -Descending | Select-Object -First 6 | ForEach-Object { '{0} {1:N1}' -f $_.Name, $_.GB }
'all of them {0:N1}' -f (($all | Measure-Object PagedMemorySize64 -Sum).Sum / 1GB)
"""


def usage():
    """In GB: this run's memory, its most so far, the whole PC's and the PC's limit."""
    kernel = ctypes.WinDLL("kernel32")
    run, pc = (ctypes.c_size_t * 10)(80), (ctypes.c_size_t * 13)(104)   # each structure starts with its size
    if not (kernel.K32GetProcessMemoryInfo(ctypes.c_void_p(-1), run, 80) and kernel.K32GetPerformanceInfo(pc, 104)):
        raise ctypes.WinError()
    return run[7] / GB, run[8] / GB, pc[1] * pc[10] / GB, pc[2] * pc[10] / GB


def log(step, programs=False):
    """Print the memory in use at `step`, and the biggest programs when asked to or when the PC is nearly full.
    The page file grows into the free disk space, so that is there too."""
    if sys.platform != "win32":
        return
    try:
        run, most, total, limit = usage()
        print(f"Memory {step}: this run {run:.1f} GB ({most:.1f} at most), the PC {total:.1f} of {limit:.1f} GB, "
              f"{shutil.disk_usage(__file__).free / GB:.0f} GB of disk free")
        if programs or total > NEARLY_FULL * limit:
            names = subprocess.run(["powershell", "-NoProfile", "-Command", PROGRAMS], capture_output=True, text=True,
                                   timeout=60, creationflags=subprocess.CREATE_NO_WINDOW).stdout.split("\n")
            print("  GB by program: " + ", ".join(name.strip() for name in names if name.strip()))
    except Exception as e:  # noqa: BLE001  a missing line is never a reason to stop
        print(f"[warn] memory not read: {e!r}")
