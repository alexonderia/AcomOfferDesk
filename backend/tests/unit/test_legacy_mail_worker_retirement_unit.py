"""Run the rollout helper with a fake Docker CLI inside a networkless container."""
import json
from pathlib import Path
import shutil
import subprocess

import pytest


ROOT = Path(__file__).resolve().parents[3]
HARNESS = r'''
import json, os, pathlib, subprocess, sys
binpath = pathlib.Path('/tmp/fake-bin')
binpath.mkdir()
docker = binpath / 'docker'
docker.write_text("""#!/bin/sh
if [ "$1" = info ]; then exit 0; fi
if [ "$1" = stop ]; then echo "$*" >> /tmp/stopped; exit 0; fi
case "$3" in
  '{{.Id}}') [ "$LEGACY_EXISTS" = yes ] || exit 1; echo legacy-id ;;
  *com.docker.compose.service*) echo "$LEGACY_SERVICE" ;;
  *com.docker.compose.project*)
    if [ "$4" = backend ]; then echo project-a; else echo "$LEGACY_PROJECT"; fi ;;
  *) exit 2 ;;
esac
""")
docker.chmod(0o755)
result = subprocess.run(['sh', '/src/retire.sh'], env=dict(os.environ, PATH=str(binpath)+':'+os.environ['PATH']), capture_output=True)
stopped = pathlib.Path('/tmp/stopped')
print(json.dumps({'code': result.returncode, 'stopped': stopped.read_text() if stopped.exists() else ''}))
'''


@pytest.fixture(scope="module")
def docker_cli():
    docker = shutil.which("docker")
    if not docker or subprocess.run([docker, "info"], capture_output=True).returncode:
        pytest.skip("Docker is required for isolated rollout-helper tests")
    return docker


@pytest.mark.parametrize("exists,service,project,success,stopped", [
    ("yes", "notifications_worker", "project-a", True, True),
    ("no", "notifications_worker", "project-a", True, False),
    ("yes", "unrelated-service", "project-a", False, False),
    ("yes", "notifications_worker", "project-b", False, False),
])
def test_only_confirmed_legacy_worker_is_stopped(docker_cli, exists, service, project, success, stopped):
    result = subprocess.run([docker_cli, "run", "--rm", "--network", "none",
        "--mount", f"type=bind,source={ROOT / 'scripts/stop-legacy-mail-worker.sh'},target=/src/retire.sh,readonly",
        "-e", f"LEGACY_EXISTS={exists}", "-e", f"LEGACY_SERVICE={service}", "-e", f"LEGACY_PROJECT={project}",
        "python:3.12-slim", "python", "-c", HARNESS], capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stderr
    data = json.loads(result.stdout)
    assert (data["code"] == 0) is success
    assert bool(data["stopped"]) is stopped
    if stopped:
        assert data["stopped"].strip() == "stop --time 30 legacy-id"
