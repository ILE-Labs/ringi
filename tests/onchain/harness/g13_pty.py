"""G-13 on the Linux server: ckb-cli v2.0.0 signs from a keystore account, the password typed at ckb-cli's own prompt.

A person would type the password in a terminal. Here a pseudo-terminal (Python's pty module) stands in for the
terminal and types it when ckb-cli prints its prompt. The same password is also tried through a plain pipe, to record
whether ckb-cli accepts that. CKB_CLI_HOME is a folder inside this throwaway working folder.

Usage: python3 -I g13_pty.py <work dir> <ckb-cli> <key file> <message>
Prints one JSON object.
"""

import json
import os
import pty
import re
import select
import shutil
import subprocess
import sys
import time

work, cli, key_file, message = sys.argv[1:5]
home = os.path.join(work, "ckb-cli-home")
shutil.rmtree(home, ignore_errors=True)  # a fresh keystore each run (throwaway folder)
os.makedirs(home, exist_ok=True)
ANSI = re.compile(r"\[[0-9;]*m")
env = dict(os.environ, CKB_CLI_HOME=home)
PASSWORD = b"ringi-g13-throwaway-password"


def run_pty(args, answers, timeout=60):
    """Run ckb-cli on a pseudo-terminal; when its output ends with a prompt in `answers`, type the answer."""
    pid, fd = pty.fork()
    if pid == 0:
        os.execve(cli, [cli] + args, env)
    out = b""
    typed = []
    t0 = time.time()
    pending = list(answers)
    while True:
        if time.time() - t0 > timeout:
            os.kill(pid, 9)
            break
        r, _, _ = select.select([fd], [], [], 0.2)
        if r:
            try:
                chunk = os.read(fd, 4096)
            except OSError:
                break
            if not chunk:
                break
            out += chunk
            if pending and out.rstrip().endswith(pending[0][0]):
                prompt, answer = pending.pop(0)
                os.write(fd, answer + b"\n")
                typed.append({"prompt": prompt.decode(), "typed_after_ms": int((time.time() - t0) * 1000)})
    _, status = os.waitpid(pid, 0)
    return {"exit": os.waitstatus_to_exitcode(status), "output": out.decode(errors="replace"), "typed": typed}


result = {"utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "ckb_cli_version": subprocess.run([cli, "--version"], capture_output=True, text=True).stdout.strip()}
imp = run_pty(["account", "import", "--privkey-path", key_file, "--local-only", "--no-color"], [(b"Password:", PASSWORD), (b"Repeat password:", PASSWORD)])
imp["output"] = ANSI.sub("", imp["output"])
result["import"] = imp
m = re.search(r"lock_arg:\s*(0x[0-9a-f]{40})", imp["output"])
lock_arg = m.group(1) if m else None
result["lock_arg"] = lock_arg
lst = subprocess.run([cli, "account", "list", "--local-only", "--output-format", "json"], capture_output=True, text=True, env=env)
result["account_list"] = lst.stdout.strip()
sign_args = ["util", "sign-message", "--from-account", lock_arg, "--message", message, "--recoverable", "--output-format", "json", "--local-only", "--no-color"]
result["sign_command"] = "CKB_CLI_HOME=<work>/ckb-cli-home ckb-cli " + " ".join(sign_args)
sig = run_pty(sign_args, [(b"Password:", PASSWORD)])
result["sign_pty"] = sig
piped = subprocess.run([cli] + sign_args, input=PASSWORD + b"\n", capture_output=True, env=env, timeout=60)
result["sign_piped"] = {"exit": piped.returncode, "stdout": piped.stdout.decode(errors="replace"), "stderr": piped.stderr.decode(errors="replace")}
wrong = run_pty(sign_args, [(b"Password:", b"not-the-password")])
result["sign_wrong_password"] = wrong
print(json.dumps(result))
