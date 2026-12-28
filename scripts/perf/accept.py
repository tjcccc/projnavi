"""Run the unmodified acceptance suite on the three same-version binaries."""

import shlex
import subprocess
import sys
from pathlib import Path

from builds import COMMANDS

cmd = [sys.executable, str(Path(__file__).with_name("run.py")), "--check"]
for key in ("optimized", "rust", "blood"):
    cmd += ["--cli", key + "=" + shlex.join(COMMANDS[key])]
for options in [["--sizes", "100,1000"], ["--repo", "../marifold", "--query", "agent event"]]:
    subprocess.run(cmd + options, check=True)
