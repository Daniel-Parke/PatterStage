#!/usr/bin/env python3
"""Opt-in stalled-fixture diagnosis. The normal T-0205 suite never loads this."""
from __future__ import annotations

from contextlib import contextmanager
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import shlex
import shutil
import sys
import tempfile
import time
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
SOURCE = {
    "release-install-http-context-probe.py": "f8ebd7ffff2dbdd48857a2e988d7558a1cdc7aab",
    "release-install-http-probe.py": "6ee7993df0c8e475d1e540a7bb807b4178288fb2",
    "release-install-http-curl-bridge.py": "17bca68ff1ff8d11465f978638787f05ef76e280",
    "release-http-phase-observer.py": "a0127f927beab21a7e837f2cb15c675e4ddc0a33",
}
READ = '''  if ! IFS= read -r -d '' -t 25 kind <&"$channel" || [[ "$kind" != OK ]] ||'''
AFTER_READ = '''  exec {channel}>&-
  if [[ ! "$status" =~ ^[0-9]+$ ]] || ((status > 255)); then'''
COMPLETED = r'''  printf '%s\n' "$status" >> "$T0202_ROOT/context-completed"'''
RETURNED = r'''  printf '%s\n' "$status" >> "$T0202_ROOT/context-returned-exits"
  printf '%s' "$output"'''
WATCHDOG = '''timeout --kill-after=0.2 6 bash --noprofile --norc "$T0202_ROOT/probe.sh" >"$T0202_ROOT/stdout" 2>"$T0202_ROOT/stderr"'''
STATUS = r'''printf '%s\n' "$?" > "$T0202_ROOT/status"'''
PHASES = {0: ("watchdog-enter", "watchdog-return"),
          21: ("rpc-wait", "rpc-read", "completed-append", "returned-append")}


def instrument(source: str, destination: Path) -> str:
    def marker(ordinal: int, phase: str) -> str:
        write = (f"builtin printf '%s %s %s\\n' {ordinal} {phase} "
                 f'"$EPOCHREALTIME" 2>/dev/null >> {shlex.quote(str(destination))} || :')
        if ordinal == 21:
            return f"  if (( t0207_ordinal == 21 )); then {write}; fi\n"
        return write + "\n"

    replacements = {
        READ: "  t0207_ordinal=$(( ${t0207_ordinal:-0} + 1 ))\n" + marker(21, "rpc-wait") + READ,
        AFTER_READ: marker(21, "rpc-read") + AFTER_READ,
        COMPLETED: COMPLETED + "\n" + marker(21, "completed-append").rstrip("\n"),
        RETURNED: RETURNED.replace("\n", "\n" + marker(21, "returned-append"), 1),
        WATCHDOG + "\n" + STATUS: (
            marker(0, "watchdog-enter") + WATCHDOG + "\n" + STATUS + "\n"
            + marker(0, "watchdog-return").rstrip("\n")
        ),
    }
    if any(source.count(anchor) != 1 for anchor in replacements):
        raise ValueError("fixture anchor mismatch")
    for anchor, replacement in replacements.items():
        source = source.replace(anchor, replacement, 1)
    return source


def read_markers(path: Path) -> list[dict]:
    with path.open("rb") as handle:
        data = handle.read(513)
    if len(data) > 512 or (data and not data.endswith(b"\n")):
        raise ValueError("marker framing")
    observed, seen = [], set()
    for line in data.splitlines():
        match = re.fullmatch(rb"(0|21) ([a-z-]+) ([0-9]{10,11})\.([0-9]{6})", line)
        if not match:
            raise ValueError("marker shape")
        ordinal, phase, seconds, micros = match.groups()
        ordinal, phase = int(ordinal), phase.decode("ascii")
        if phase not in PHASES[ordinal] or phase in seen:
            raise ValueError("marker scope")
        seen.add(phase)
        observed.append({"ordinal": ordinal, "phase": phase, "wallUs": int(seconds) * 10**6 + int(micros)})
    ordered = ("watchdog-enter", *PHASES[21], "watchdog-return")
    if [row["phase"] for row in observed] != [phase for phase in ordered if phase in seen]:
        raise ValueError("marker order")
    return observed


def load_module(name: str, source: Path):
    spec = importlib.util.spec_from_file_location(name, source)
    if spec is None or spec.loader is None:
        raise ValueError("fixture import")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@contextmanager
def instrument_context(namespace: dict, destination: Path):
    original_importlib = namespace["importlib"]

    def fixture_spec(name, path):
        if path != namespace["FIXTURE"]:
            raise ValueError("unexpected fixture import")
        spec = importlib.util.spec_from_file_location(name, path)
        if spec is None or spec.loader is None:
            raise ValueError("fixture loader")
        original_exec = spec.loader.exec_module

        def exec_module(module):
            original_exec(module)
            original_writer = module.shell_file

            def write(path: Path, shell: str):
                if path.name == "supervisor.sh":
                    shell = instrument(shell, destination)
                elif path.name == "probe.sh":
                    shell = "t0207_ordinal=0\n" + shell
                original_writer(path, shell)

            module.shell_file = write

        spec.loader.exec_module = exec_module
        return spec

    namespace["importlib"] = SimpleNamespace(util=SimpleNamespace(
        spec_from_file_location=fixture_spec, module_from_spec=importlib.util.module_from_spec))
    try:
        yield
    finally:
        namespace["importlib"] = original_importlib


def clocks() -> list[int]:
    return [time.monotonic_ns(), time.time_ns(), time.monotonic_ns()]


def capture_actual(callback, case: str, bash: str, reference: Path | None, receipt: Path) -> dict:
    # This does not interpret the observed command's exit or replace its result.
    # The caller owns the existing phase observer, assertions and artifact directory.
    with tempfile.TemporaryDirectory(prefix="t0207-markers-") as scratch:
        marker = Path(scratch) / "markers"
        marker.touch(mode=0o600, exist_ok=False)
        before = clocks()
        returned = False
        try:
            with instrument_context(callback.__globals__, marker):
                result = callback(case, bash, reference)
            returned = True
            return result
        finally:
            after = clocks()
            try:
                markers = read_markers(marker)
            except (OSError, ValueError):
                markers = []
            bounded = bool(markers and markers[0]["phase"] == "watchdog-enter"
                           and markers[-1]["phase"] == "watchdog-return")
            try:
                with receipt.open("x", encoding="utf-8") as output:
                    json.dump({"version": 1, "actualInvocation": True, "case": "stalled",
                               "probeReturned": returned, "watchdogBoundsPresent": bounded,
                               "clockSamples": {"before": before, "after": after},
                               "markers": markers}, output, allow_nan=False)
                    output.write("\n")
            except OSError:
                # A missing diagnostic receipt is inconclusive. Never replace
                # the original fixture return or exception with a write error.
                pass


def observe(context, phase, bash: str, destination: Path) -> dict:
    measurement = {}
    before = clocks()
    with instrument_context(vars(context), destination):
        with phase.decorate(measurement):
            try:
                result = context.observe("stalled", bash)
            except Exception:
                result = None
    after = clocks()

    markers = read_markers(destination)
    projected = phase.selected(result) if result is not None else None
    events = [{"phase": row["phase"], "bridgeRequestOrdinal": 22,
               "startMonotonicNs": row["startMonotonicNs"], "endMonotonicNs": row["endMonotonicNs"],
               "completed": row["completed"]}
              for row in measurement["events"] if row["requestId"] == 22
              and row["phase"] in ("native.communicate", "bridge-send")]
    return {"version": 1, "markers": markers, "events": events,
            "clockSamples": {"before": before, "after": after},
            "fixtureResultAvailable": projected is not None,
            "probeExit": projected["flags"]["probeExit"] if projected else None,
            "counts": projected["counts"] if projected else None,
            "sameShellContext": projected["flags"]["sameShellContext"] if projected else None,
            "diagnosticCleanupComplete": measurement["ownedProcessesStopped"] and measurement["objectsRestored"]}


def main() -> int:
    if sys.argv[1:] != ["--run-stalled-diagnostic"]:
        print("Pass --run-stalled-diagnostic only for an approved synthetic fixture.", file=sys.stderr)
        return 2
    try:
        for name, expected in SOURCE.items():
            data = (HERE / name).read_bytes()
            header = f"blob {len(data)}\0".encode()
            if hashlib.sha1(header + data).hexdigest() != expected:
                raise ValueError("source pin")
        sys.dont_write_bytecode = True
        context = load_module("t0207_context", HERE / "release-install-http-context-probe.py")
        phase = load_module("t0207_observer", HERE / "release-http-phase-observer.py")
        bash = shutil.which("bash")
        if bash is None:
            raise ValueError("Bash unavailable")
        with tempfile.TemporaryDirectory(prefix="t0207-") as temp:
            destination = Path(temp) / "markers"
            destination.touch(mode=0o600, exist_ok=False)
            report = observe(context, phase, bash, destination)
        print(json.dumps(report, allow_nan=False))
        return 0 if (report["fixtureResultAvailable"] and report["diagnosticCleanupComplete"]
                     and report["sameShellContext"] and report["markers"]
                     and report["markers"][0]["phase"] == "watchdog-enter"
                     and report["markers"][-1]["phase"] == "watchdog-return") else 1
    except Exception:
        print("Diagnostic unavailable. No raw fixture output retained.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
