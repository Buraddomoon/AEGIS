from sqlalchemy import func, select
from sqlalchemy.orm import Session

from aegis import workspace_db
from aegis.catalog.store import initialize, reference
from aegis.config import settings
from aegis.lab_runner import atomic_policy, behavior_policy
from aegis.models import (
    LEGACY_WORKSPACE_ID,
    Asset,
    AttackTechnique,
    Laboratory,
    TestDefinition,
    uid,
)

DEMO_TESTS = [
    {
        "id": "demo-shell",
        "name": "Interpretador Unix • marcador benigno",
        "description": "Simula a telemetria de um shell que escreve um marcador. Nenhum processo é executado no host.",
        "technique_id": "T1059.004",
        "behavior": "unix-shell-marker",
        "demo_outcome": "DETECTED",
    },
    {
        "id": "demo-powershell",
        "name": "PowerShell • script benigno",
        "description": "Representação sintética de execução PowerShell benigna. Não representa validação de um endpoint Windows.",
        "technique_id": "T1059.001",
        "behavior": "powershell-marker",
        "demo_outcome": "OBSERVED_NOT_ALERTED",
    },
    {
        "id": "demo-process-discovery",
        "name": "Descoberta de processos • coleta ausente",
        "description": "Simula enumeração de processos sem evidência de coleta para demonstrar incerteza de telemetria.",
        "technique_id": "T1057",
        "behavior": "process-enumeration",
        "demo_outcome": "NO_TELEMETRY",
    },
    {
        "id": "demo-file-marker",
        "name": "Arquivo temporário • correlação de logs",
        "description": "Artefato sintético para testar o fluxo de coleta indisponível. Sem associação ATT&CK: criação de arquivo genérico não justifica uma técnica.",
        "technique_id": None,
        "behavior": "temporary-marker",
        "demo_outcome": "INCONCLUSIVE",
    },
]


def create_demo_lab(db: Session, workspace_id: str = LEGACY_WORKSPACE_ID) -> Laboratory:
    lab = Laboratory(
        id=uid(),
        name="Demo Lab",
        kind="demo",
        authorized=True,
        owner="Administrador local",
        environment_version=1,
        description="Ambiente fictício. Nenhuma máquina externa é acessada.",
        isolation="Adaptadores em memória; sem subprocessos, rede ou acesso ao host.",
    )
    db.add(lab)
    db.flush()
    db.add(
        Asset(
            laboratory_id=lab.id,
            name="endpoint-demo-01",
            platform="Synthetic",
            external_id="aegis-demo-01"
            if workspace_id == LEGACY_WORKSPACE_ID
            else f"demo-{workspace_id}",
            synthetic=True,
        )
    )
    return lab


def seed(db: Session) -> dict:
    directory = settings().fixtures_path / "attack"
    initialize(
        db, (directory / "enterprise.json").read_bytes(), (directory / "LICENSE.txt").read_bytes()
    )
    catalog = reference(db)
    if settings().windows_runner_config is not None:
        from aegis.windows_labs import seed_profile

        seed_profile(db)
    labs = select(Laboratory).where(Laboratory.kind == "demo")
    if workspace_db.installed(db):
        labs = labs.where(Laboratory.workspace_id == LEGACY_WORKSPACE_ID)
    lab = db.scalar(labs.limit(1))
    if not lab:
        lab = create_demo_lab(db)
    for item in DEMO_TESTS:
        if not db.get(TestDefinition, item["id"]):
            db.add(
                TestDefinition(
                    **item,
                    expected_rule="aegis-" + item["id"],
                    cleanup="Descartar contexto sintético; nenhum arquivo externo é criado.",
                    prerequisites="Demo Lab autorizado e worker ativo.",
                    approved=True,
                )
            )
    if not db.get(TestDefinition, "linux-file-marker-v1"):
        db.add(
            TestDefinition(
                id="linux-file-marker-v1",
                name="Linux • marcador benigno real",
                description="Cria e remove 43 bytes no tmpfs do runner isolado. Comprovante não é telemetria defensiva.",
                technique_id=None,
                behavior="temporary-marker",
                execution_kind="linux_marker",
                platform="Linux",
                cleanup="Remover somente proof.marker e receipt.json do diretório UUID; confirmação pelo runner.",
                prerequisites="Binding revisado, preflight mTLS vigente, laboratório autorizado e aprovação separada.",
                risk="low",
                approved=True,
                expected_rule="",
                demo_outcome="",
            )
        )
    if not db.get(TestDefinition, atomic_policy.DEFINITION_ID):
        db.add(
            TestDefinition(
                id=atomic_policy.DEFINITION_ID,
                name="Linux • Atomic revisado: permissões de arquivo próprio",
                description="T1222.002 adaptado: fchmod0400→0600 em43bytes próprios; não executa shell/chmod upstream. Revisão fixada e binding específico obrigatórios.",
                technique_id="T1222.002",
                behavior=atomic_policy.BEHAVIOR,
                execution_kind="linux_marker",
                platform="Linux",
                cleanup="Remover somente proof.marker e receipt.json do UUID; nunca arquivos desconhecidos.",
                prerequisites="Revisão Atomic fixada, runner exclusivo sem privilégios, binding e mTLS vigentes, lab autorizado e aprovação segregada.",
                risk="low",
                approved=True,
                expected_rule="",
                demo_outcome="",
            )
        )
    for kind, profile in behavior_policy.PROFILES.items():
        if not db.get(TestDefinition, profile["definition_id"]):
            db.add(
                TestDefinition(
                    id=profile["definition_id"],
                    name="Linux • "
                    + (
                        "processo benigno fixo" if kind == "process" else "script Unix fixo benigno"
                    ),
                    description="Perfil opt-in revisado por hash; um filho fixo, sem rede. Recibo não é telemetria defensiva.",
                    technique_id=profile["technique_id"],
                    behavior=profile["behavior"],
                    execution_kind="linux_marker",
                    platform="Linux",
                    cleanup="Remover somente proof.marker e receipt.json do UUID após recolher processos; preservar desconhecidos.",
                    prerequisites="Imagem/programa fixados, binding exclusivo revisado, mTLS vigente, lab autorizado e aprovação segregada.",
                    risk="low",
                    approved=True,
                    expected_rule="",
                    demo_outcome="",
                )
            )
    active_count = db.scalar(
        select(func.count())
        .select_from(AttackTechnique)
        .where(
            AttackTechnique.present_in_current,
            ~AttackTechnique.revoked,
            ~AttackTechnique.deprecated,
        )
    )
    db.commit()
    return {
        "laboratory_id": lab.id,
        "dataset_version": catalog["version"],
        "catalog_release_id": catalog["release_id"],
        "techniques": active_count,
        "tests": len(DEMO_TESTS),
    }
