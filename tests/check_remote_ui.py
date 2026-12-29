#!/usr/bin/env python3
"""Fails when the browser panel and the module's parameters drift apart.

usage: check_remote_ui.py <program that prints chain_params> <remote-ui-schema.json>
"""
import json
import subprocess
import sys

module = json.loads(subprocess.check_output([sys.argv[1]]))
with open(sys.argv[2]) as f:
    schema = json.load(f)

engine = {p["key"]: p for p in module
          if not p.get("readonly") and p.get("access") != "read"}
panel = {p["key"]: p for p in schema["params"]}
placed = [k for page in schema["pages"] for sub in page["sub"]
          for k in sub["cells"] if k]

problems = []
for key in sorted(set(engine) - set(panel)):
    problems.append(f"{key}: the module has it, the panel does not")
for key in sorted(set(panel) - set(engine)):
    problems.append(f"{key}: the panel has it, the module does not")
for key in sorted(set(engine) - set(placed)):
    problems.append(f"{key}: on no page of the panel")
for key in sorted(set(placed) - set(panel)):
    problems.append(f"{key}: on a page but not in the parameter list")
for key in sorted(set(engine) & set(panel)):
    for field in ("type", "min", "max", "default", "options"):
        if engine[key].get(field) != panel[key].get(field):
            problems.append(f"{key}: {field} is {engine[key].get(field)!r} in the "
                            f"module but {panel[key].get(field)!r} in the panel")

for line in problems:
    print("remote UI:", line)
print(f"remote UI: {len(panel)} parameters, {len(problems)} problems")
sys.exit(1 if problems else 0)
