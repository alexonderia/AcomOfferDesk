"""Exercise the actual deployment revision gate with read-only GitHub API doubles."""
import json
from pathlib import Path
import shutil
import subprocess

import pytest
import yaml


@pytest.mark.parametrize("event,ref,head,ci_status,ci_conclusion,allowed", [
    ("workflow_run","refs/heads/dev","a"*40,"completed","success",True),
    ("workflow_run","refs/heads/dev","b"*40,"completed","success",False),
    ("workflow_dispatch","refs/heads/test","a"*40,"completed","success",True),
    ("workflow_dispatch","refs/heads/dev","a"*40,"completed","success",False),
    ("workflow_dispatch","refs/heads/test","a"*40,"in_progress",None,False),
    ("workflow_dispatch","refs/heads/test","a"*40,"completed","failure",False),
])
def test_deployment_requires_current_test_sha_with_successful_ci(event,ref,head,ci_status,ci_conclusion,allowed):
    node=shutil.which("node")
    if not node:
        pytest.skip("Node.js is required to exercise the GitHub script")
    path=Path(__file__).resolve().parents[3]/".github/workflows/deploy.yml"
    workflow=yaml.safe_load(path.read_text(encoding="utf-8"))
    script=workflow["jobs"]["verified-revision"]["steps"][0]["with"]["script"]
    harness="""
const fs=require('fs');
const input=JSON.parse(fs.readFileSync(0,'utf8'));
const context={repo:{owner:'owner',repo:'repo'},eventName:input.event,ref:input.ref,sha:input.head,
 payload:input.event==='workflow_run'?{workflow_run:{head_sha:input.head}}:{}};
const github={rest:{git:{getRef:async()=>({data:{object:{sha:'a'.repeat(40)}}})},
 actions:{listWorkflowRuns:async()=>({data:{workflow_runs:[{id:1,head_repository:{full_name:'owner/repo'},status:input.status,conclusion:input.conclusion}]}})}}};
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
let output=null;
new AsyncFunction('github','context','core',input.script)(github,context,{setOutput:(name,value)=>{output=value;}})
 .then(()=>process.stdout.write(JSON.stringify({allowed:true,output})))
 .catch(()=>process.stdout.write(JSON.stringify({allowed:false})));
"""
    result=subprocess.run([node,"-e",harness],input=json.dumps({"event":event,"ref":ref,"head":head,"status":ci_status,"conclusion":ci_conclusion,"script":script}),
                          text=True,capture_output=True,check=True)
    outcome=json.loads(result.stdout)
    assert outcome["allowed"] is allowed
    if allowed:
        assert outcome["output"]=="a"*40
