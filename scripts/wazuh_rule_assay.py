"""Run the specifically authorized, offline Wazuh rule deployment assay."""

import argparse
import json
import os
import re
import sqlite3
import subprocess
import time
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from pathlib import Path
from uuid import UUID, uuid4

from aegis.domain.validation import digest
from aegis.integrations.wazuh_rule_package import (
    FORMAT,
    RULE_ID,
    RULE_XML,
    NativeValidation,
    ReviewedManager,
    RuleApproval,
    RulePackage,
    approve_package,
    prepare_package,
)
from aegis.models import User
from aegis.operations.vault import private_directory, sync_directory
from aegis.operations.wazuh_rule_deployment import RuleDeployment

REPO = Path(__file__).resolve().parents[1]
ASSAYS = REPO / ".local/wazuh-rule-assay"
IMAGE = json.loads((REPO / "labs/wazuh/images.json").read_text())["images"]["manager"]
IMAGE_ID = IMAGE.split("@")[1]
ANALYSISD = "/var/ossec/bin/wazuh-analysisd"
LOGTEST = "/var/ossec/bin/wazuh-logtest"
MANAGER_PYTHON = "/var/ossec/framework/python/bin/python3"
LABEL = "org.aegis.wazuh-rule-assay"
PROBE_FIELD = "aegis_lab_review_probe"
CONTROL_FIELD = "aegis_lab_review_control"
POSITIVE = {PROBE_FIELD: "issue-18-v1"}
NEGATIVE = {PROBE_FIELD: "issue-18-v2"}
CONTROL_ID = 100202
CONFIG = """<ossec_config>
  <global>
    <jsonout_output>yes</jsonout_output><alerts_log>yes</alerts_log>
    <logall>no</logall><logall_json>no</logall_json>
    <email_notification>no</email_notification>
  </global>
  <logging><log_format>plain</log_format></logging>
  <alerts><log_alert_level>3</log_alert_level></alerts>
  <active-response><disabled>yes</disabled></active-response>
  <ruleset>
    <decoder_include>ruleset/decoders/0006-json_decoders.xml</decoder_include>
    <rule_include>etc/aegis_control.xml</rule_include>
    <rule_dir>etc/rules</rule_dir>
    {candidate}
  </ruleset>
  <rule_test>
    <enabled>yes</enabled><threads>1</threads>
    <max_sessions>4</max_sessions><session_timeout>10s</session_timeout>
  </rule_test>
</ossec_config>
"""
CONTROL_XML = b"""<group name="aegis_assay_control,">
  <rule id="1" level="0" noalert="1">
    <category>syslog</category>
    <description>AEGIS assay syslog category</description>
  </rule>
  <rule id="100202" level="3">
    <decoded_as>json</decoded_as>
    <field name="aegis_lab_review_control" type="pcre2">\\Aissue-18-control\\z</field>
    <description>AEGIS disposable laboratory control</description>
  </rule>
</group>
"""
START = (
    "cp /var/ossec/data_tmp/exclusion/var/ossec/etc/internal_options.conf "
    "/var/ossec/etc/internal_options.conf && "
    "chgrp wazuh /var/ossec/etc/internal_options.conf && "
    "chmod 0640 /var/ossec/etc/internal_options.conf && "
    f"exec {ANALYSISD} -f"
)
SEND = """
import socket
import sys
with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as channel:
    channel.settimeout(2)
    channel.connect("/var/ossec/queue/sockets/queue")
    channel.sendall(b"1:aegis-rule-assay:" + sys.stdin.buffer.read(512))
"""
READY = """
import socket
with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as channel:
    channel.settimeout(1)
    channel.connect('/var/ossec/queue/sockets/logtest')
"""
MOUNTS = {
    "ossec.conf": "/var/ossec/etc/ossec.conf",
    "shadow.conf": "/var/ossec/etc/aegis_shadow.conf",
    "control.xml": "/var/ossec/etc/aegis_control.xml",
    "candidate.xml": "/var/ossec/etc/aegis_shadow.xml",
    "local_internal_options.conf": "/var/ossec/etc/local_internal_options.conf",
    "rules": "/var/ossec/etc/rules",
    "stock-rules": "/var/ossec/ruleset/rules",
}


class AssayError(RuntimeError):
    pass


def canonical(document):
    return json.dumps(document, sort_keys=True, indent=2) + "\n"


def record(root, name, document):
    path = root / name
    with path.open("x", encoding="utf-8") as stream:
        stream.write(canonical(document))
        stream.flush()
        os.fsync(stream.fileno())
    sync_directory(root)
    return digest(document)


def docker(*args, data=None, timeout=15, check=True):
    result = subprocess.run(
        ["/usr/bin/docker", *args], input=data, capture_output=True, timeout=timeout, check=False
    )
    if check and result.returncode:
        message = (result.stderr or result.stdout).decode(errors="replace").strip()[-2000:]
        raise AssayError(f"Docker {args[0]} falhou, código {result.returncode}: {message}")
    return result


class DisposableManager:
    def __init__(self, root, attempt, container):
        if not re.fullmatch(r"[0-9a-f]{64}", container):
            raise AssayError("ID de contêiner inválido.")
        self.root, self.attempt, self.container = root, attempt, container

    def _inspect(self):
        return json.loads(docker("container", "inspect", self.container).stdout)[0]

    def reviewed_target(self):
        info = self._inspect()
        host = info["HostConfig"]
        bound = {(mount["Source"], mount["Destination"], mount["RW"]) for mount in info["Mounts"]}
        expected = {(str(self.root / n), target, False) for n, target in MOUNTS.items()}
        if (
            info["Id"] != self.container
            or info["Config"]["Labels"].get(LABEL) != str(self.attempt)
            or info["Image"] != IMAGE_ID
            or host["NetworkMode"] != "none"
            or host["Privileged"]
            or host["PortBindings"]
            or bound != expected
            or info["Path"] != "/bin/bash"
            or info["Args"] != ["-ec", START]
        ):
            raise AssayError("Contêiner ou isolamento diverge do destino da #18.")
        inventory = {
            "container": self.container,
            "image_sha256": IMAGE_ID,
            "network": host["NetworkMode"],
            "inputs": {
                name: sha256((self.root / name).read_bytes()).hexdigest()
                for name in MOUNTS
                if name not in {"rules", "stock-rules"}
            },
        }
        if any((self.root / "stock-rules").iterdir()):
            raise AssayError("O ruleset do ensaio recebeu regras fora do perfil.")
        return ReviewedManager(
            laboratory_id=self.attempt,
            manager_id=UUID(hex=self.container[:32]),
            manager_version="4.14.9",
            inventory_sha256=digest(inventory),
        )

    def exec(self, *args, data=None, check=True):
        return docker("exec", "-i", self.container, *args, data=data, check=check)

    def ready(self):
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            result = self.exec(MANAGER_PYTHON, "-I", "-c", READY, check=False)
            if result.returncode == 0:
                return
            if not self._inspect()["State"]["Running"]:
                break
            time.sleep(0.4)
        details = docker("logs", "--tail", "25", self.container, check=False)
        raise AssayError(
            "Motor Wazuh indisponível: " + details.stderr.decode(errors="replace")[-2000:]
        )

    def restart(self):
        self.reviewed_target()
        docker("restart", "--time", "5", self.container, timeout=20)
        self.ready()

    def validate_syntax(self, package):
        version_result = self.exec(ANALYSISD, "-V")
        version = (version_result.stdout + version_result.stderr).decode(errors="replace")
        if "v4.14.9" not in version:
            raise AssayError("Versão nativa divergente.")
        result = self.exec(ANALYSISD, "-t", "-d", "-c", "/var/ossec/etc/aegis_shadow.conf")
        output = result.stdout + result.stderr
        diagnostics = [
            line for line in output.splitlines() if re.search(rb": (ERROR|CRITICAL|WARNING):", line)
        ]
        if diagnostics or (b"Adding rule: etc/aegis_shadow.xml" not in output):
            raise AssayError(
                "Falha de validação do ruleset: "
                + b"\n".join(diagnostics).decode(errors="replace")[-1800:]
            )
        document = {
            "synthetic": True,
            "engine": "wazuh-analysisd v4.14.9",
            "configuration_check_exit_code": result.returncode,
            "output_sha256": sha256(output).hexdigest(),
            "package_sha256": package.sha256,
            "candidate_xml_sha256": sha256(RULE_XML).hexdigest(),
            "target": self.reviewed_target().model_dump(mode="json"),
        }
        return NativeValidation(
            package_sha256=package.sha256,
            evidence_sha256=record(self.root, "syntax.json", document),
        )

    def _logtest(self, sample):
        result = self.exec(LOGTEST, data=(json.dumps(sample) + "\n").encode())
        raw = result.stdout + result.stderr
        output = raw.decode(errors="replace")
        if not re.search(r"(?m)^\s*name:\s+'json'\s*$", output):
            raise AssayError("O logtest não confirmou o decoder JSON: " + output[-1600:])
        identifiers = re.findall(r"(?m)^\s*id:\s+'(\d+)'\s*$", output)
        return {
            "decoder": "json",
            "rule_ids": [int(identifier) for identifier in identifiers],
            "output_sha256": sha256(raw).hexdigest(),
        }

    def _manager_alerts(self, batch, installed):
        samples = (
            POSITIVE | {"aegis_assay_batch": batch},
            NEGATIVE | {"aegis_assay_batch": batch},
            {CONTROL_FIELD: "issue-18-control", "aegis_assay_batch": batch},
        )
        for sample in samples:
            self.exec(MANAGER_PYTHON, "-I", "-c", SEND, data=json.dumps(sample).encode())
        deadline = time.monotonic() + 12
        matches = []
        while time.monotonic() < deadline:
            result = self.exec(
                "/usr/bin/tail", "-n", "30", "/var/ossec/logs/alerts/alerts.json", check=False
            )
            if result.returncode == 0:
                alerts = [json.loads(line) for line in result.stdout.splitlines()]
                matches = [
                    row for row in alerts if row.get("data", {}).get("aegis_assay_batch") == batch
                ]
                ids = [int(row["rule"]["id"]) for row in matches]
                if CONTROL_ID in ids and (not installed or RULE_ID in ids):
                    break
            time.sleep(0.25)
        expected = [RULE_ID, CONTROL_ID] if installed else [CONTROL_ID]
        if sorted(int(row["rule"]["id"]) for row in matches) != expected:
            raise AssayError("O motor não produziu os alertas esperados para o lote sintético.")
        for row in matches:
            if row["location"] != "aegis-rule-assay" or (
                int(row["rule"]["id"]) == RULE_ID
                and row["data"].get(PROBE_FIELD) != POSITIVE[PROBE_FIELD]
            ):
                raise AssayError("Alerta sintético divergente da carga aprovada.")
        return [{"rule_id": int(row["rule"]["id"]), "alert_sha256": digest(row)} for row in matches]

    def verify_loaded(self, *, installed):
        positive, negative = self._logtest(POSITIVE), self._logtest(NEGATIVE)
        if positive["rule_ids"] != ([RULE_ID] if installed else []) or negative["rule_ids"]:
            raise AssayError("Correspondência do ruleset carregado divergente.")
        batch = uuid4().hex
        return record(
            self.root,
            f"engine-{batch}.json",
            {
                "synthetic": True,
                "candidate_loaded": installed,
                "positive_logtest": positive,
                "negative_logtest": negative,
                "correlation_batch": batch,
                "manager_alerts": self._manager_alerts(batch, installed),
            },
        )

    def cleanup(self):
        owned = self.owned_containers()
        if owned:
            if owned != [self.container]:
                raise AssayError("O inventário dos contêineres descartáveis diverge.")
            self.reviewed_target()
            docker("rm", "--force", "--volumes", self.container)
        if self.owned_containers():
            raise AssayError("O contêiner descartável ainda consta no inventário.")
        return record(self.root, "cleanup.json", {"remaining_owned_containers": 0})

    def owned_containers(self):
        result = docker("ps", "-aq", "--no-trunc", "--filter", f"label={LABEL}={self.attempt}")
        return result.stdout.decode().splitlines()


def create_manager(attempt):
    private_directory(ASSAYS)
    root = ASSAYS / str(attempt)
    root.mkdir(mode=0o700)
    (root / "rules").mkdir(mode=0o755)
    (root / "stock-rules").mkdir(mode=0o755)
    files = {
        "ossec.conf": CONFIG.format(candidate="").encode(),
        "shadow.conf": CONFIG.format(
            candidate="<rule_include>etc/aegis_shadow.xml</rule_include>"
        ).encode(),
        "control.xml": CONTROL_XML,
        "candidate.xml": RULE_XML,
        "local_internal_options.conf": b"analysisd.event_threads=1\nanalysisd.rule_matching_threads=1\n",
    }
    for name, content in files.items():
        path = root / name
        path.write_bytes(content)
        path.chmod(0o644)
    sync_directory(root)
    sync_directory(ASSAYS)
    mounts = [
        arg
        for name, destination in MOUNTS.items()
        for arg in ("--mount", f"type=bind,src={root / name},dst={destination},readonly")
    ]
    created = docker(
        "create",
        "--pull",
        "never",
        "--network",
        "none",
        "--memory",
        "768m",
        "--cpus",
        "1",
        "--pids-limit",
        "192",
        "--cap-drop",
        "ALL",
        "--cap-add",
        "SYS_CHROOT",
        "--cap-add",
        "SETUID",
        "--cap-add",
        "SETGID",
        "--cap-add",
        "DAC_OVERRIDE",
        "--cap-add",
        "CHOWN",
        "--security-opt",
        "no-new-privileges",
        "--label",
        f"{LABEL}={attempt}",
        "--name",
        f"aegis-wazuh-rule-{attempt.hex}",
        *mounts,
        "--entrypoint",
        "/bin/bash",
        IMAGE_ID,
        "-ec",
        START,
    )
    container = created.stdout.decode().strip()
    record(root, "manager.json", {"container": container})
    return DisposableManager(root, attempt, container)


def prepare(attempt):
    manager = create_manager(attempt)
    try:
        target = manager.reviewed_target()
        docker("start", manager.container)
        manager.ready()
        requester = User(id=str(uuid4()), active=True, role="operator")
        package = prepare_package(
            format_id=FORMAT,
            content=RULE_XML,
            operation_id=attempt,
            target=target,
            requester=requester,
        )
        validation = manager.validate_syntax(package)
        baseline = manager.verify_loaded(installed=False)
        record(
            manager.root,
            "prepared.json",
            {
                "package": package.model_dump(mode="json"),
                "validation": validation.model_dump(mode="json"),
                "baseline_sha256": baseline,
            },
        )
        print(
            canonical(
                {
                    "attempt": str(attempt),
                    "package_sha256": package.sha256,
                    "baseline_sha256": baseline,
                    "syntax_sha256": validation.evidence_sha256,
                }
            ),
            end="",
        )
    except BaseException as error:
        record(manager.root, "prepare-failure.json", {"error": str(error)[:2000]})
        manager.cleanup()
        raise


def load_manager(attempt):
    root = ASSAYS / str(attempt)
    return DisposableManager(
        root, attempt, json.loads((root / "manager.json").read_text())["container"]
    )


def journal_phases(root):
    path = root / "deployment.sqlite3"
    if not path.exists():
        return []
    with sqlite3.connect(path) as db:
        return [row[0] for row in db.execute("SELECT phase FROM events ORDER BY sequence")]


def finish(attempt, confirmed_sha256):
    manager = load_manager(attempt)
    prepared = json.loads((manager.root / "prepared.json").read_text())
    package = RulePackage.model_validate(prepared["package"])
    validation = NativeValidation.model_validate(prepared["validation"])
    syntax = json.loads((manager.root / "syntax.json").read_text())
    if (
        confirmed_sha256 != package.sha256
        or digest(syntax) != validation.evidence_sha256
        or syntax["target"] != package.target.model_dump(mode="json")
    ):
        raise AssayError("A confirmação ou a prova oficial diverge do pacote preparado.")
    approval_path = manager.root / "approval.json"
    if approval_path.exists() or (manager.root / "cleanup.json").exists():
        raise AssayError("A autorização do ensaio é de uso único.")
    requester = User(id=str(package.requester_id), active=True, role="operator")
    reviewer = User(id=str(uuid4()), active=True, role="administrator")
    now = datetime.now(UTC)
    approval = approve_package(
        package,
        confirmed_sha256=confirmed_sha256,
        validation=validation,
        current_target=manager.reviewed_target(),
        requester=requester,
        reviewer=reviewer,
        now=now,
        expires_at=now + timedelta(minutes=15),
    )
    record(manager.root, "approval.json", approval.model_dump(mode="json"))
    deployment = RuleDeployment(manager.root, manager)
    try:
        applied = deployment.apply(
            package,
            approval,
            validation,
            requester=requester,
            reviewer=reviewer,
            authorized_package_sha256=confirmed_sha256,
        )
    finally:
        if journal_phases(manager.root):
            rolled_back = deployment.rollback(package, approval)
        cleanup = manager.cleanup()
    result = {
        "result": "RULE_DEPLOYMENT_VERIFIED_CLEANED",
        "synthetic": True,
        "package_sha256": package.sha256,
        "syntax_sha256": validation.evidence_sha256,
        "baseline_sha256": prepared["baseline_sha256"],
        "applied_sha256": applied,
        "rollback_sha256": rolled_back,
        "cleanup_sha256": cleanup,
        "journal_phases": journal_phases(manager.root),
    }
    record(manager.root, "result.json", result)
    print(canonical(result), end="")


def recover(attempt):
    manager = load_manager(attempt)
    if (manager.root / "cleanup.json").exists():
        if manager.owned_containers():
            raise AssayError("Inventário diverge da prova de encerramento.")
        return
    approval_path = manager.root / "approval.json"
    phases = journal_phases(manager.root)
    if phases and phases[-1] != "ROLLED_BACK":
        package = RulePackage.model_validate(
            json.loads((manager.root / "prepared.json").read_text())["package"]
        )
        approval = RuleApproval.model_validate_json(approval_path.read_bytes())
        RuleDeployment(manager.root, manager).rollback(package, approval)
    manager.cleanup()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    setup = commands.add_parser("prepare")
    setup.add_argument("--attempt", type=UUID, required=True)
    setup.add_argument("--confirm-disposable-manager", action="store_true", required=True)
    deploy = commands.add_parser("finish")
    deploy.add_argument("--attempt", type=UUID, required=True)
    deploy.add_argument("--confirm-package-sha256", required=True)
    cleanup = commands.add_parser("recover")
    cleanup.add_argument("--attempt", type=UUID, required=True)
    args = parser.parse_args()
    if args.action == "prepare":
        prepare(args.attempt)
    elif args.action == "finish":
        finish(args.attempt, args.confirm_package_sha256)
    else:
        recover(args.attempt)


if __name__ == "__main__":
    main()
