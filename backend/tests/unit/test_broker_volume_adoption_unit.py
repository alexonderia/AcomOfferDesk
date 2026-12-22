import os
from pathlib import Path
import shutil
import subprocess

import pytest
import yaml


@pytest.mark.parametrize("present,mount_type,configured,hostname,node,longname,allowed", [
    ("1","volume","","","","",True),
    ("1","volume","different-volume","","","",False),
    ("1","bind","","","","",False),
    ("0","volume","","","","",True),
    ("1","volume","","different-host","","",False),
    ("1","volume","","","custom@legacy-broker-host","",False),
    ("1","volume","","","","true",False),
    ("1","volume","","legacy-broker-host","rabbit@legacy-broker-host","",True),
])
def test_deploy_preserves_existing_broker_data(tmp_path,present,mount_type,configured,hostname,node,longname,allowed):
    bash = ("C:/Program Files/Git/bin/bash.exe" if os.name == "nt" else shutil.which("bash"))
    if not bash or not Path(bash).exists():
        pytest.skip("Bash is required for deployment script validation")
    workflow = yaml.safe_load((Path(__file__).resolve().parents[3]/".github/workflows/deploy.yml").read_text(encoding="utf-8"))
    script = workflow["jobs"]["deploy"]["steps"][0]["with"]["script"]
    start=script.index("ensure_runtime_flag() {")
    end=script.index("# Validate runtime selection",start)
    fragment=script[start:end]
    env_path=tmp_path/"runtime.env"
    env_path.write_text("EMAIL_ENABLED=false\n"+(f"RABBITMQ_DATA_VOLUME={configured}\n" if configured else "")
                        +(f"RABBITMQ_HOSTNAME={hostname}\n" if hostname else ""))
    harness=r'''
set -e
fail_order_db_prerequisite() { echo REFUSED >&2; exit 12; }
docker() {
  [ "$TEST_BROKER_PRESENT" = "1" ] || return 1
  if [ "$2" = "--format" ]; then
    case "$3" in
      *'.Type'*) echo "$TEST_MOUNT_TYPE" ;;
      *'.Name'*) echo "existing-broker-data" ;;
      *'.Hostname'*) echo "legacy-broker-host" ;;
      *'.Config.Env'*) printf 'RABBITMQ_NODENAME=%s\nRABBITMQ_USE_LONGNAME=%s\n' "$TEST_NODE" "$TEST_LONGNAME" ;;
    esac
  fi
}
'''
    env=dict(os.environ,APP_ENV_FILE=env_path.as_posix(),TEST_BROKER_PRESENT=present,TEST_MOUNT_TYPE=mount_type,
             TEST_NODE=node,TEST_LONGNAME=longname)
    result=subprocess.run([bash,"-c",harness+fragment],env=env,text=True,capture_output=True)
    assert (result.returncode==0) is allowed, result.stderr
    content=env_path.read_text()
    assert "EMAIL_ENABLED=false" in content
    if allowed and present=="1":
        assert "RABBITMQ_DATA_VOLUME=existing-broker-data" in content
        assert "RABBITMQ_DATA_VOLUME_EXTERNAL=true" in content
        assert "RABBITMQ_HOSTNAME=legacy-broker-host" in content
    if not allowed:
        assert "RABBITMQ_DATA_VOLUME_EXTERNAL" not in content
