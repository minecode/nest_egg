"""Static guard for the invariant «nada de rede no motor» (CLAUDE.md): backend/app/ must not
import network or process modules, nor call os.system/os.popen and friends.

The engine runs in the browser (Pyodide) and no financial data may leave the user's folder, so
the check is on the source (ast), not on what happens to run in a test.

Scope and exclusions:
- every .py under backend/app/, including main.py. main.py is the FastAPI dev harness; it imports
  fastapi/starlette, which are not on the forbidden list (the network is served by uvicorn from
  outside). Instead, fastapi/starlette/uvicorn are only allowed in main.py (second test).
- asyncio as such is allowed (Pyodide code may need coroutines), but its network/process entry
  points are not (see FORBIDDEN_ATTRS).
- ALLOWED below is the place for a justified exception; it is empty today and a stale entry fails.
"""
import ast
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"

FORBIDDEN_MODULES = {
    # network
    "socket", "ssl", "urllib", "http", "httpx", "requests", "aiohttp", "ftplib", "smtplib", "poplib",
    "imaplib", "telnetlib", "xmlrpc", "websocket", "websockets", "urllib3", "socketserver", "webbrowser",
    # Pyodide's own ways out of the worker (pyfetch, js.fetch, XMLHttpRequest)
    "pyodide.http", "js", "pyodide_js",
    # processes
    "subprocess", "multiprocessing", "asyncio.subprocess", "pty",
}
OS_FORBIDDEN = {"system", "popen", "fork", "forkpty", "posix_spawn", "posix_spawnp", "startfile",
                "execl", "execle", "execlp", "execlpe", "execv", "execve", "execvp", "execvpe",
                "spawnl", "spawnle", "spawnlp", "spawnlpe", "spawnv", "spawnve", "spawnvp", "spawnvpe"}
FORBIDDEN_ATTRS = {"open_connection", "open_unix_connection", "create_connection", "start_server",
                   "create_subprocess_exec", "create_subprocess_shell", "pyfetch"}
HARNESS_ONLY = {"fastapi", "starlette", "uvicorn"}
HARNESS = "main.py"

# (file, what) -> why it is acceptable. Keep empty unless there is a reviewed reason.
ALLOWED: dict[tuple[str, str], str] = {}


def _forbidden_module(name: str) -> bool:
    return any(name == m or name.startswith(m + ".") for m in FORBIDDEN_MODULES)


def violations(source: str, filename: str = "<src>") -> list[tuple[int, str]]:
    """(line, what) for every forbidden import or call in `source`."""
    tree = ast.parse(source, filename=filename)
    found: list[tuple[int, str]] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for a in node.names:
                if _forbidden_module(a.name):
                    found.append((node.lineno, f"import {a.name}"))
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            if _forbidden_module(node.module):
                found.append((node.lineno, f"from {node.module} import"))
            for a in node.names:
                if _forbidden_module(f"{node.module}.{a.name}"):
                    found.append((node.lineno, f"from {node.module} import {a.name}"))
                if node.module == "os" and a.name in OS_FORBIDDEN:
                    found.append((node.lineno, f"from os import {a.name}"))
        elif isinstance(node, ast.Attribute):
            if isinstance(node.value, ast.Name) and node.value.id == "os" and node.attr in OS_FORBIDDEN:
                found.append((node.lineno, f"os.{node.attr}"))
            elif node.attr in FORBIDDEN_ATTRS:
                found.append((node.lineno, f".{node.attr}"))
        elif isinstance(node, ast.Call):
            f = node.func
            dynamic = (isinstance(f, ast.Name) and f.id == "__import__") or (
                isinstance(f, ast.Attribute) and f.attr == "import_module")
            if dynamic:
                arg = node.args[0] if node.args else None
                if not (isinstance(arg, ast.Constant) and isinstance(arg.value, str)):
                    found.append((node.lineno, "dynamic import with a computed name"))
                elif _forbidden_module(arg.value):
                    found.append((node.lineno, f"dynamic import {arg.value}"))
    return found


def _sources():
    files = sorted(p for p in APP.rglob("*.py") if "__pycache__" not in p.parts)
    assert len(files) > 10, "the guard found almost no engine modules: wrong path?"
    return files


def test_engine_has_no_network_or_process_access():
    found, used_allowances = [], set()
    for path in _sources():
        rel = path.relative_to(APP).as_posix()
        for line, what in violations(path.read_text(encoding="utf-8"), rel):
            if (rel, what) in ALLOWED:
                used_allowances.add((rel, what))
            else:
                found.append(f"app/{rel}:{line}: {what}")
    assert found == [], "network/process access in the engine:\n" + "\n".join(found)
    assert set(ALLOWED) == used_allowances, f"stale ALLOWED entries: {set(ALLOWED) - used_allowances}"


def test_web_framework_only_in_the_dev_harness():
    found = []
    for path in _sources():
        rel = path.relative_to(APP).as_posix()
        if rel == HARNESS:
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"), filename=rel)):
            names = [a.name for a in node.names] if isinstance(node, ast.Import) else (
                [node.module] if isinstance(node, ast.ImportFrom) and node.level == 0 and node.module else [])
            found += [f"app/{rel}:{node.lineno}: {n}" for n in names if n.split(".")[0] in HARNESS_ONLY]
    assert found == [], "fastapi/starlette/uvicorn outside main.py:\n" + "\n".join(found)


def test_guard_catches_the_usual_ways_out():
    """The guard itself must not be vacuous."""
    bad = '''
import socket
import urllib.request
from http import client
from http.client import HTTPSConnection
import requests as r
from os import system
from pyodide.http import pyfetch
import js
def f():
    import subprocess
    os.popen("ls")
    os.system("ls")
    __import__("httpx")
    importlib.import_module(name)
    asyncio.open_connection("h", 1)
    asyncio.create_subprocess_exec("ls")
'''
    whats = {w for _, w in violations(bad)}
    assert whats >= {
        "import socket", "import urllib.request", "from http import", "from http.client import",
        "import requests", "from os import system", "from pyodide.http import", "import js",
        "import subprocess", "os.popen", "os.system", "dynamic import httpx",
        "dynamic import with a computed name", ".open_connection", ".create_subprocess_exec",
    }, whats
    ok = '''
import os, re, json, zipfile, asyncio
from pathlib import Path
from os import path, replace
from .storage import backup
os.replace("a", "b"); os.path.join("a"); os.environ.get("X")
import httpx_like_name
'''
    assert violations(ok) == []
