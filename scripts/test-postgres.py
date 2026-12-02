"""Run PostgreSQL regressions in a disposable container, never a runtime DB."""
from __future__ import annotations

import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
import uuid


def main() -> int:
    root = Path(__file__).resolve().parents[1]
    name = f"acom-refactor-test-{uuid.uuid4().hex[:12]}"
    password = secrets.token_hex(24)
    image = os.environ.get("ACOM_TEST_POSTGRES_IMAGE", "postgres:16.13-alpine3.23")
    broker_image = os.environ.get("ACOM_TEST_RABBITMQ_IMAGE",
        "rabbitmq@sha256:e582c0bc7766f3342496d8485efb5a1df782b5ce3886ad017e2eaae442311f69")
    created = False
    broker_created = False
    broker_name = f"{name}-mq"
    with_broker = "--with-broker" in sys.argv
    args = [arg for arg in sys.argv[1:] if arg != "--with-broker"]
    try:
        subprocess.run([
            "docker", "run", "--detach", "--name", name, "--label", "acom.disposable-test=true",
            "--tmpfs", "/var/lib/postgresql/data", "--publish", "127.0.0.1::5432",
            "--env", "POSTGRES_DB=acom_refactor_test", "--env", "POSTGRES_USER=acom_test",
            "--env", f"POSTGRES_PASSWORD={password}", image,
        ], check=True, stdout=subprocess.DEVNULL)
        created = True
        deadline = time.monotonic() + 60
        while subprocess.run(["docker", "exec", name, "pg_isready", "-U", "acom_test", "-d", "acom_refactor_test"],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
            if time.monotonic() >= deadline:
                raise RuntimeError("Изолированный PostgreSQL не запустился за 60 секунд")
            time.sleep(0.5)
        bindings = json.loads(subprocess.check_output(["docker", "inspect", "--format", "{{json .NetworkSettings.Ports}}", name]))
        port = bindings["5432/tcp"][0]["HostPort"]
        env = dict(os.environ, PYTHONPATH=str(root / "backend"),
                   ACOM_TEST_DATABASE_URL=f"postgresql://acom_test:{password}@127.0.0.1:{port}/acom_refactor_test")
        if with_broker:
            subprocess.run(["docker", "run", "--detach", "--name", broker_name,
                "--label", "acom.disposable-test=true", "--tmpfs", "/var/lib/rabbitmq",
                "--publish", "127.0.0.1::5672", "--env", "RABBITMQ_DEFAULT_USER=acom_test",
                "--env", "RABBITMQ_SERVER_ADDITIONAL_ERL_ARGS=+S 2:2 +A 2",
                "--env", "RABBITMQ_CTL_ERL_ARGS=+S 1:1 +A 1",
                "--env", f"RABBITMQ_DEFAULT_PASS={password}", broker_image],
                check=True, stdout=subprocess.DEVNULL)
            broker_created = True
            deadline = time.monotonic() + 60
            while subprocess.run(["docker", "exec", "--user", "rabbitmq", broker_name, "rabbitmq-diagnostics", "-q", "check_port_connectivity"],
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
                if time.monotonic() >= deadline:
                    subprocess.run(["docker", "logs", "--tail", "40", broker_name], check=False)
                    raise RuntimeError("Изолированный RabbitMQ не запустился за 60 секунд")
                time.sleep(0.5)
            ports = json.loads(subprocess.check_output(["docker", "inspect", "--format", "{{json .NetworkSettings.Ports}}", broker_name]))
            broker_port = ports["5672/tcp"][0]["HostPort"]
            env["ACOM_TEST_BROKER_URL"] = f"amqp://acom_test:{password}@127.0.0.1:{broker_port}/"
        return subprocess.run([sys.executable, "-m", "pytest", "backend/tests/postgres", "-q", *args],
                              cwd=root, env=env).returncode
    finally:
        if broker_created:
            subprocess.run(["docker", "rm", "--force", broker_name], check=False, stdout=subprocess.DEVNULL)
        if created:
            subprocess.run(["docker", "rm", "--force", name], check=False, stdout=subprocess.DEVNULL)


if __name__ == "__main__":
    raise SystemExit(main())
