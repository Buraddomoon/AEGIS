# Subconjunto controlado do Caldera — #34

Fonte `c8b6ef3`: #133 revisão do fornecedor fechada e #134 adaptadores fechados.
A capacidade reutiliza um subconjunto revisado do Caldera sem virar controle
ofensivo genérico. O subconjunto de operações, abilities e alvos remotos
autorizados permanece **vazio** e a execução segue desconectada.

- #133 — API v2 oficial, licença Apache-2.0 e versão 5.3.0 fixadas em
  `b24f6e7a99cab19cbf417009bda9b9c6c81abc31`; modelo de ameaças e fixture oficial
  de saúde. Evidência em `../evidence/caldera-2026-12-03/README.md`.
- #134 — `CalderaRestrictedAdapter` com diagnóstico HTTPS de saúde somente
  leitura (`trust_env=False`, sem redirect/retry) e execução desconectada
  (`CALDERA_EXECUTION_DISCONNECTED`); `CalderaFixtureAdapter` só sintético
  (`connected=False`) mapeando estados, cancelamento, timeouts e recibos
  terminais idempotentes por allowlist de escopo exato. Telemetria e veredito
  ficam com um `TelemetryProvider` independente; recibo não gera `DETECTED`.
  Contrato em `../operations/caldera-fixture.md`.

Testes reais: `pytest tests/test_caldera_fixture_adapter.py
tests/integrations/test_caldera_adapter.py tests/test_caldera_health_fixture.py
tests/test_domain.py` — 110 aprovados (53/37/3/17), dados sintéticos em memória,
um aviso Starlette/HTTPX. CI integral `49355059256` (Validate AEGIS) SUCCESS nas
quatro partições Python e no React; `49355059277` (Review) SUCCESS. Validação
complementar anterior em VM QEMU/KVM sem rede (14/12) registrada no contrato de
operação; não equivale a ensaio nativo nem a CI.

Implementado e testado por contrato/fixtures locais + CI verde. **Pendentes por
falta de infraestrutura e autorização próprias, não concedidas por esta entrega:**
autenticação HTTP contra servidor Caldera real, ensaio externo nativo e
implantação. Nenhum segredo em Git, logs ou issue; Demo preservado, sem operação
Lab/SIEM. Aceite conjunto da #34 registrado nos comentários das issues em
15/12/2026; último hash `c8b6ef372dbf6d6b77e5de12a167958d6b5edcda`, `main`
sincronizada. Entrega encerrada; parar neste escopo.
