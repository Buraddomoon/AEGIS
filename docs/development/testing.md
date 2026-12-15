# Testes e evidências

## Catálogo e cobertura ATT&CK para ICS — #40

Com PostgreSQL e Redis descartáveis selecionados por `DATABASE_URL` e
`REDIS_URL`, execute em sequência:

```sh
.venv/bin/pytest -q tests/test_attack_ics.py tests/test_attack_api.py tests/test_attack_document.py tests/test_attack_context.py
npm --prefix apps/web test
make lint
make build
.venv/bin/python scripts/attack_ics_e2e.py
```

A [reprodução da projeção](../integrations/mitre-attack.md#attck-for-ics--40)
usa o bundle oficial e a licença fixados. O teste no Firefox autentica uma
conta descartável e consulta a aplicação em loopback na porta 19442.
Verifica a troca Enterprise/ICS, release, filtros e denominadores a
1440 e 390 px. O roteiro compara os dados das tabelas de catálogo,
campanhas, aprovações, resultados e relatórios antes e depois. Usa um
schema próprio, encerrado ao final, e salva capturas em
`.local/issue-40/`. O navegador usa o fluxo de leitura e o roteiro
dispensa worker e novas simulações.

## Idioma e acessibilidade — #39

Use `npm --prefix apps/web test` para verificar formatos em pt-BR/en-US,
conversão de instantes entre fusos, estados textuais e os componentes.
Em `make e2e`, o Firefox verifica foco inicial, link de salto, abertura e
fechamento de diálogos por teclado, estado na matriz, formulário de campanha,
dados do gráfico, menu móvel e rolagem interna da tabela. Os testes também
medem contraste dos controles e estados amostrados e verificam o layout a
1440 e 390 px. A rolagem horizontal nas tabelas e na matriz fica contida
em regiões com nome e foco próprios.

A prova usa o Demo sintético com PostgreSQL e Redis descartáveis. A
verificação de nomes e estados é automatizada no DOM. Uso com leitores
de tela e ampliação do navegador exige avaliação adicional.

## Isolamento por workspace — #31

Em PostgreSQL 17 e Redis descartáveis, execute as suítes em sequência.

```sh
.venv/bin/pytest tests/test_workspace_migration.py tests/test_workspace_isolation.py -q
npm --prefix apps/web test
npm --prefix apps/web run build
.venv/bin/pytest tests/native_workspace_browser.py -q -s
```

A migração é exercitada sobre histórico sintético populado, incluindo aprovação,
eventos, evidências e relatório congelado. A matriz de isolamento usa o papel
restrito de runtime para verificar consultas, IDs indiretos, exports, fila,
agendamento, recuperação do worker e reuso de conexão. Ela também verifica a
inclusão de políticas no inventário e a recusa de um inventário parcial.

O teste opt-in usa Chromium real, API em loopback e dois workspaces sintéticos
em schema descartável. Se o Chromium já instalado estiver em outro caminho,
aponte `AEGIS_WORKSPACE_CHROMIUM` para o executável. Exercita troca de contexto, acesso direto, relatório
e concessão, alteração e revogação de associação. Encerra a API e o navegador,
remove o papel e deixa capturas no diretório temporário do pytest. Os testes
não acessam Demo, Linux, Wazuh ou volumes originais. A preparação para uso está
em [Autorização](../security/authorization.md#seleção-e-autorização-de-workspace--126).

## Recuperação entre hosts — #29

Contrato sem Docker/PG/rede, inclusive no Windows:

```sh
.venv/bin/pytest tests/test_operational_recovery.py tests/test_recovery_guards.py tests/test_recovery_probe.py -q --tb=short
```

Plano/ator/prazo/budget/IDs, host distinto, integridade, nomes/links/tamanhos do
arquivo e limites de medição. Não confundir contratos com o ensaio nativo.
`make test-recovery` inclui também esses novos contratos na suíte completa.

O workflow manual `operational-recovery.yml` prepara imagens/plano e espera
aprovação posterior do pacote exato na #121. Só depois cria origem sintética,
transporta o conjunto cifrado e restaura em outro job/host vazio, com papéis
mínimos, falha/rollback real e novo ciclo Demo. Sem backups humanos/Labs.
Proposta, secret temporário, orçamento, isolamento e cleanup descritos no
[runbook](../operations/operational-demo-recovery.md). Não disparar o ensaio
com autorização antiga nem renovar candidato/tentativa consumida.

## Retenção de histórico — #27

```sh
make test-retention
make test-retention-native-fixture
make test-retention-native-apply
```

O primeiro target usa temporários privados e age/X25519 real, sem PG/Redis/Docker.
Cobre política/mínimo distinto, holds, incompletos, hashes/deriva, locks, cifra,
restauração simulada, falha de cleanup/exclusão, validade, aprovação exata, uso
único e CLI/dry-run. Não confundir o callback de fixture com restore nativo.

O segundo é **opt-in**, fora da coleta padrão/CI: usa a imagem PostgreSQL17 local,
uma fonte e clones novos sem rede/portas/mounts persistentes, somente tmpfs. Cria
fixture relacional não vazia com evidência/evento, recibo, auditoria, versões,
synthetic=true e relatório congelado relacionado a duas runs; dump/age/restore e
inventários de dados/estrutura reais verificam preservação byte a byte e cleanup.
Não é o schema completo da app nem ensaio de laboratório ou dados humanos.
Não abre volumes originais, acessa Demo ou executa marcador. Sem implantação.
`test-retention-native-apply` complementa o roundtrip reduzido: aplica todo o
Alembic atual em PostgreSQL novo sem rede, insere uma fixture sintética relacional
e usa a CLI real, sem substituir restore/transporte, para nove snapshots distintos.
Confere mínimo de sete, hold adicional, dry-run, drift, aplicação com aprovação
exclusiva de fixture, redução exata dos bytes em claro e restore após a remoção.
Compara inventários completos de dados/estrutura antes/depois e preserva fonte,
arquivos cifrados, relações e relatórios congelados. Não acessa PG/Redis de testes
compartilhados ou qualquer banco humano. O teste permanece opt-in, fora da CI.
Ver [operação e limites](../operations/history-retention.md).

## Conexões defensivas — #26

Somente arquivos temporários, HTTP em memória e TLS loopback:

```sh
.venv/bin/pytest tests/test_defensive_profiles.py tests/test_wazuh_tls.py tests/test_wazuh_collection.py tests/test_wazuh_availability.py -q --tb=short
```

Com PG/Redis15 de testes disponíveis, credenciais somente no processo e sem
outra suíte compartilhada, executar **sequencialmente**:

```sh
.venv/bin/pytest tests/test_defensive_connector_api.py tests/test_wazuh_campaigns.py tests/test_binding_review.py tests/test_security.py tests/test_integrations.py -q --tb=short
npm --prefix apps/web test
make lint
make build
.venv/bin/python scripts/defensive_profiles_e2e.py
```

O E2E aplica Alembic/seed somente em schema próprio, cria conta/ativo/lab
**offline** e catálogo temporários e inicia API em18790 e servidor HTTPS próprio
em loopback. Processo de API exclusivo do harness traduz somente o IP de fixture
192.0.2.10 para esse servidor; TLS verifica CA e SNI originais. Não altera o
transporte da aplicação normal. Firefox usa a API real, sem interceptações, para
selecionar/revisar, consultar um único `GET /`, verificar confirmação descartada,
diagnóstico sanitizado e desativar. Captura1440/390px; finally encerra API/TLS,
remove schema e limites próprios. Logs/provas/PKI privada ficam em
`.local/defensive-profiles/acceptance-*`, nunca no Git. Nenhum contato SIEM nativo,
marcador, worker, contêiner, migração de original ou implantação. Veja
[operação](../operations/defensive-profiles.md).

## Registro fechado e múltiplos laboratórios — #25

Com PG/Redis de testes disponíveis, credenciais apenas no processo e sem outras
suítes compartilhadas, executar em sequência:

```sh
.venv/bin/pytest tests/test_lab_registry.py tests/test_lab_registry_api.py tests/test_multi_lab_execution.py tests/test_linux_campaigns.py tests/test_binding_review.py tests/test_transactions.py tests/test_scheduling.py tests/test_linux_scheduling.py tests/test_wazuh_campaigns.py tests/test_security.py tests/test_flow.py tests/test_migrations.py -q --tb=short
.venv/bin/pytest tests/test_runner_rotation_native.py tests/test_runner_persisted_probe.py tests/test_linux_binding_rotation.py tests/test_wazuh_cycle_catalog.py -q --tb=short
npm --prefix apps/web test
make lint
make build
.venv/bin/python scripts/lab_registry_e2e.py
```

Os contratos puros verificam SSRF/perfis/caminhos, symlink/FIFO/permissões/limites,
identidades duplicadas e drift. PG/HTTP em memória verifica dois runners com
artefatos temporários próprios, reservas/claims/dispatches/cleanup separados,
RBAC/CSRF, revisão/hash, mudança durante preflight, FK composta, downgrade seguro,
Windows recusado e escopos históricos preservados. Rotação/leitura b7 e adoção
de catálogo usam schemas descartáveis e runtime simulado; a coluna nova não é
exigida para ler o journal antigo. Seu tipo/nullability continuam verificados
quando ela existe. Não é transporte nativo.

O E2E cria schema, conta e API/worker próprios em18789; Alembic/seed afetam somente
o schema descartável. Firefox sem interceptar a API registra uma conexão Linux
**offline**, revogada/desconectada, com PKI de fixture inválida para transporte;
mostra Windows sem capacidade e executa duas campanhas Demo sintéticas em labs
separados, selecionando ativos pela UI e verificando histórico exato. Capturas
1440/390px, erros e provas ficam em `.local/lab-registry/acceptance-*`.
Finally encerra processos próprios e remove schema/limites da conta própria.
Não inicia contêineres/Labs, não consulta SIEM, não implanta ou migra originais.
Ver [operação](../operations/lab-registry.md).

## Contas, papéis e sessões — #24

Com PostgreSQL e Redis de testes já disponíveis e credenciais verificadas apenas
no ambiente do processo, executar em sequência, sem outras suítes PG/Redis15:

```sh
.venv/bin/pytest tests/test_user_maintenance.py tests/test_user_authorization_lifecycle.py tests/test_security.py tests/test_cleanup.py tests/test_scheduling.py tests/test_linux_campaigns.py -q --tb=short
.venv/bin/pytest tests/test_flow.py tests/test_transactions.py tests/test_wazuh_campaigns.py tests/test_scheduled_reports.py -q --tb=short
npm --prefix apps/web test
make lint
make build
.venv/bin/python scripts/user_maintenance_e2e.py
```

O roteiro cria schema exclusivo e três contas descartáveis; Alembic/seed afetam
somente esse schema. Inicia apenas API própria em18788, sem worker/contêineres/Labs,
e Firefox real sem interceptar ou substituir a API. Exercita proteção do último
administrador, viewer/operator, papel, senha administrativa/própria, desativação/
reativação e sessões antigas; captura1440/390px após estabilizar a navegação.
Finally encerra API e remove schema/chaves próprias. Provas e falhas ficam em
`.local/user-maintenance/acceptance-*`, sem senhas nos resumos. Campos de senha
são usados apenas em stdin/memória/formulário, sem contas fixas no produto.

API/worker verificam PostgreSQL concorrente, dependência administrativa lida antes
do lock, login concorrente à senha, expiração/CSRF/limites, revogação antes do start,
na fila, durante execução e cleanup. Aprovação/escopo/resultado anterior mantêm
identidade/hash/conteúdo; nenhum desses fixtures comprova transporte nativo.
Ver [checkpoint](user-maintenance-checkpoint.md) e [provas integradas da #24](../evidence/user-maintenance-2026-11-25/INTEGRATED-24.md).
O bloqueio inicial de sincronização foi resolvido; os registros distinguem a fase
local anterior da fonte integrada e de sua CI.

## Recorrência Linux delimitada — #23

Preparação do ensaio nativo da #104: `tests/test_scheduling_native_preparation.py`
verifica pacote, autorização exata/TTL/ator/host, receita sem originais/portas/
socket, colisões, fence e inspeção independente de imagem/limites/mounts/comando.
Não chama Docker nem executa marcador. [Procedimento e aprovação](../operations/scheduling-native.md).

Política e origem de snapshots, sem PostgreSQL/rede/runner:

```sh
.venv/bin/pytest tests/test_linux_scheduling_policy.py -q --tb=short
```

Integração requer Linux, PostgreSQL e Redis de testes já disponíveis. Executar
em sequência, usando somente schema descartável/Redis15 e runner em temporários:

```sh
.venv/bin/pytest tests/test_linux_scheduling.py tests/test_scheduling.py tests/test_scheduled_reports.py tests/test_scheduled_report_api.py tests/test_linux_campaigns.py -q --tb=short
npm --prefix apps/web test
make lint
make build
```

O runner fixture executa apenas o marcador benigno local em diretórios temporários,
com transporte HTTP em memória. Verifica opt-in desligado, confirmação real,
segregação, expiração de preflight, revogação/mudança de confiança/usuários, emissão
concorrente, locks de identidade, pausa/reaprovação, resposta perdida de start,
cleanup indisponível/reserva retida, rollback e dois snapshots/exports reais de
fixture. Não é ensaio nativo, mTLS de laboratório ou prova de conectividade SIEM.
Não adicionar skips para contornar Windows (`fcntl` é requisito do runner Linux).

`scheduling.test.tsx` e `scheduled-reports.test.tsx` verificam confirmação real,
orçamento, segregação e origem contraditória. O E2E Demo existente em
`scripts/e2e.py` cobre criação/aprovação/emissão e snapshots no Firefox, somente
com dados sintéticos. Ensaio nativo da #104 exige ambiente e pacote especificamente
aprovados conforme [operação](../operations/scheduling.md); não é iniciado por
esses testes nem pela flag de opt-in.

## Comparação entre laboratórios — #21

Somente fixtures sintéticas e PostgreSQL/schema descartável, sem Linux/Wazuh:

```sh
.venv/bin/pytest tests/test_environment_comparison.py tests/test_environment_analytics.py tests/test_analytics_queries.py tests/test_analytics_api.py tests/test_coverage_comparison.py tests/test_pdf_reporting.py tests/test_pdf_api.py tests/test_analytics_selection.py -q --tb=short
npm --prefix apps/web test
make lint
make build
make audit
```

O contrato verifica incompletos/legado/releases diferentes, resultados parciais,
modos separados, denominadores e delta condicionado; a API verifica RR/READ ONLY
efetivo e escrita recusada, concorrência nos dois lados, limites sem truncamento,
drift de resultados/referência, origem contraditória, export/viewer e ausência de
novas runs/resultados/eventos por consulta. JSON/HTML/PDF compartilham o documento;
HTML é parseado e PDF conferido por parser/identidades/hash. Relatórios existentes
mantêm contratos. React cobre seleção, respostas tardias/divergentes, invalidação,
cancelamento de download, motivos e parâmetros de exportação.

Após build, execute separadamente (PG e Redis15 de testes já disponíveis):

```sh
.venv/bin/python scripts/environment_comparison_e2e.py
```

O harness cria schema, dois laboratórios Demo e uma conta UI próprios,
aplica migrações/seed somente nesse schema, inicia API/worker próprios em18787
e duas runs **sintéticas** via API normal. Firefox sem interceptar a API exerce
as três classificações e os três exports. Uma nova solicitação sintética fica
PENDING_APPROVAL para provocar409 de membros alterados, sem alterar histórico.
JSON original é preservado para verificar a serialização determinística Python;
`JSON.stringify` muda representações como0.0 e não implementa esse contrato.
Compara bytes de relatórios individuais JSON/HTML/PDF antes/depois; captura1440px/
390px e recusa overflow/erro JS. Provas ficam privadas em
`.local/environment-comparison/acceptance-*`; falhas também são retidas.
O finally encerra processos próprios, remove schema e limites da conta própria.
Nunca inicia contêineres, laboratórios nativos ou migra originais. Não executar
em paralelo a outras suítes PG/Redis15. Credenciais de infraestrutura são
selecionadas só no ambiente do processo, sem modificar contas/grants/.env.

## Revisão administrativa ATT&CK — #19

Executar em sequência, com PG/Redis15 de testes já disponíveis:

```sh
.venv/bin/pytest tests/test_attack_review.py tests/test_attack_api.py tests/test_attack_publication.py tests/test_attack_cli.py tests/test_attack_artifacts.py tests/test_attack_document.py tests/test_migrations.py -q --tb=short
npm --prefix apps/web test
make lint
make build
```

97casos Python pertinentes passaram em23/11, incluindo20novos de revisão:
RBAC/opt-in, hash/destino/drift, limites, arquivos não regulares, leitura SQL
efetivamente read-only e ausência de efeito web. Publicação já testa locks
concorrentes/rollback, imutabilidade, escopos anteriores e relatórios preservados.
Os fixtures reduzidos de transição continuam explicitamente sintéticos.
React125casos/18arquivos, incluindo10novos de revisão/races;21casos do glob à parte.

Para o percurso offline no Firefox, com SPA já construída e candidato oficial
**já preparado e revisado** em cache privado:

```sh
.venv/bin/python scripts/attack_review_e2e.py \
  --candidate-cache /CAMINHO/PRIVADO/attack-catalog \
  --candidate-id SHA256_EXATO_DO_CANDIDATO
```

O roteiro revalida a fonte, copia somente esse candidato para um temporário
privado, cria schema exclusivo, aplica Alembic/seed ali, inicia API/worker próprios
em18786 e usa Redis15 em sequência. A CLI real é carregada com `runpy`, mudando
somente seu caminho de cache para a cópia temporária. O navegador não intercepta
nem substitui a API. Uma run Demo sintética fornece JSON/HTML/PDF históricos.
Revisão/paginação/instrução→apply host-only→recusa do plano antigo→novo plano já
aplicado; bytes dos três relatórios e documento da release anterior preservados.
Capturas1440px/390px e resumo ficam em `.local/attack-admin/acceptance-*`;
processos próprios são encerrados, schema removido e chaves de rate limit do
usuário próprio removidas. Não inicia contêineres/labs nem altera o cache original.
Falha deixa provas locais e não anuncia aceite. Não repetir se não houver
candidato legítimo; não fabricar uma versão nova. O aceite utilizou a mesma
versão20.0 já documentada, promovendo proveniência bundled→official_commit.

## Validação de consultas Sigma — #17

Executar sequencialmente com PG/Redis15 já existentes:

```sh
.venv/bin/pytest tests/test_sigma_metadata_acl.py tests/test_sigma_index_probe.py tests/test_sigma_validation.py tests/test_sigma_index.py tests/test_wazuh_tls.py tests/test_sigma_conversion.py tests/test_sigma_converter_worker.py tests/test_wazuh_collection.py tests/test_wazuh_profiles.py tests/test_sigma_mapping_api.py tests/test_wazuh_availability.py -q --tb=short
```

Fixtures de metadata, Search/Scroll e falhas verificam drift físico, TLS/destino,
hashes/escopo, negativos/falsos positivos, duplicatas, shards/total, limites,
resposta ambígua, limpeza de cursor e revogação. API usa PostgreSQL real em schema
descartável/Redis15: RBAC, CSRF, rate limit, integridade da versão salva e preservação
de versões/auditoria/cobertura. O conector em fixture usa flags de contrato real;
esses testes não são prova nativa e não iniciam SIEM ou laboratórios. Se as
credenciais locais estiverem desatualizadas, selecionar as dos serviços de testes
somente no processo; não alterar contas, grants, `.env` ou imprimir segredos.
Ensaio externo exige autorização própria conforme o
[procedimento](../operations/sigma-query-validation.md).
`test_sigma_metadata_acl.py` verifica concessão/reversão exatas, resposta perdida,
drift concorrente e identidade/isolation hash antes dos efeitos. O fixture de PATCH
aceita somente add/remove, como a API nativa; não simula suporte a test inexistente.
207casos locais passaram na fonte13ff3d8. O
[ensaio nativo autorizado de23/11](../evidence/sigma-validation-2026-11-18/VERIFIED-89.md)
é prova separada: metadata física, positiva1/negativa0, role restaurada e CLEANED.

## Conversão Sigma offline — #84/#85/#86

`make sigma-converter-setup` prepara o venv dedicado com18pins/hashes e pip check;
não reduz o parser da aplicação. Executar depois, sequencialmente com PG/Redis15:

```sh
.venv/bin/pytest tests/test_sigma_converter_worker.py tests/test_sigma_conversion.py tests/test_sigma_readiness.py tests/test_sigma_mapping.py tests/test_sigma_mapping_api.py tests/test_sigma_analysis.py -q
```

139testes pertinentes verificaram conjunto oficial isolado, golden queries,
recusas semânticas antes do processo, audit hook/efeitos reais, drift, protocolo,
timeout/ausência/capacidade e API/RBAC/integridade/histórico. Frontend115testes,
incluindo17novos para hashes/download/contexto/races, mais21de segurança do glob.
Firefox E2E gera uma consulta pelo backend/pipeline reais e observa o Blob do
download sem substituir API ou impedir a ação do navegador; confere JSON,
histórico e390px. Capturas devem usar caminho próprio para preservar as antigas.
[Provas e falhas intermediárias](../evidence/sigma-conversion-2026-11-18/README.md).
Esses ensaios são locais/Demo; não validam mapping do índice, eficácia ou operação
SIEM. Nenhum teste inicia Linux/Wazuh ou usa volumes originais.

## Comportamentos Linux fixos — #81/#82

`make test-linux-behaviors` verifica dois perfis opt-in em temporários próprios,
hash/revisão, subprocesso e shell fixos, recibo/stdout/artefato, morte do pai,
cancelamento/timeout com recolhimento do filho, drift/no replay e cleanup falho.
API/worker usam PostgreSQL em schema descartável e Redis15, PKI descartável e
transporte TestClient; não demonstram mTLS ou sensor defensivo nativo. Os casos
de falso positivo usam eventos independentes de fixture, nunca recibos convertidos
em eventos. Regressões de relatórios e recuperação abrangem os quatro perfis.
Executar sequencialmente com outras suítes PG/Redis15. O target não inicia Docker,
Linux/Wazuh, volumes originais ou ensaio. Ver [especificação](linux-behaviors-spec.md)
e [checkpoint da entrega](linux-behaviors-checkpoint.md); #83 exige autorização nova.

## Consolidação demonstrável — #12, 17/11/2026

[Checkpoint atual](release-checkpoint.md): revisão de controles com181testes
locais aprovados, auditoria Python1finding médio revisado/npm0 em16/11;
[instalação limpa](../evidence/release-2026-11-16/INSTALL.md) com build/Compose/
bootstrap/ready e Firefox real, mais `make e2e` separado. Cada rodada5runs/
20testesDemo/2snapshots/4PDFs/14capturas/zeroerrosJS; não somar rodadas como casos
novos. Cinco HTMLs pela API e quatro PDFs pelo parser; revisão visual390px.
Recursos descartáveis removidos, fonte completa idêntica/reconferida17/11.

CI integral[43954449487](https://github.com/Buraddomoon/AEGIS/actions/runs/43954449487)
aprovada na fonte `a8db6da`:3435Python/9skips e91React, quatro grupos e React
conferidos. Os441inputs executáveis são idênticos nesta entrega somente Markdown;
source-review documental é outro workflow. Demo ativo continua na imagem b8
anterior; nova imagem foi testada só em Compose temporário encerrado. Sem
repetir laboratório real ou declarar privacidade do repo/zero vulnerabilidades.
Os resultados históricos abaixo são limitados às fontes e datas que indicam.

## Retomada Wazuh com histórico — #58, 16/11/2026

`make test-wazuh-cycle` cobre compilação/inspeção dos nove serviços sem seed,
pacotes privados com PKI real temporária e rechecagem de drift, probe fixo do
journal Wazuh com runtime simulado e SQLite temporário, adoção de catálogo em
PostgreSQL descartável e tentativa única contra API/worker de teste. Casos de
resposta perdida não repetem start; histórico/escopo alterados e revisão stale
impedem o efeito. Resultado inconclusivo é preservado. Nenhum Wazuh nativo,
volume original, ativação ou autorização real é exercitado.

Rodada local:46passaram; regressões60/114/96, em sequência, conjuntos sobrepostos.
`make lint` passou. Não executar simultaneamente a outras suítes PG/Redis15.
[Procedimento e próxima etapa nativa](../../labs/wazuh/CYCLE-PREPARATION.md).

## Fonte atual validada — 13/11/2026, issue #10

A [CI integral43440100468](https://github.com/Buraddomoon/AEGIS/actions/runs/43440100468)
passou na fonte `1f667b1592c5b5e56b2843b50dcccd24e95329f5`: quatro grupos Python,
**3377passed/9skips** justificados e **91React/15arquivos**, além de lint, tipos,
formatação, build e auditorias. Coleta independente:3386=834+807+912+833,
sem overlap/omissão. Auditoria Python manteve1finding previamente revisado;
npm reportou0vulnerabilidades. Nenhum filtro/timeout/partição foi reduzido.
O [checkpoint da entrega](ci-validation-checkpoint.md) registra diagnóstico,
jobs, tempos, skips, comandos, equivalência dos inputs documentais e o Demo
anterior ainda implantado. E2E não foi reexecutado nesta entrega documental.
Os resultados históricos abaixo continuam limitados às suas respectivas fontes.

## CI particionada — 2026-11-05

A CI executa quatro partições Python complementares, com PostgreSQL/Redis
próprios por job, e um job React sem esses serviços. Runners padrão Ubuntu e
caches; **max-parallel2**, limite18min por job e cancelamento de runs redundantes.
Nenhum recurso pago foi habilitado. Lint/tipos/advisory Python rodam uma vez no
shard0; checks React continuam completos. Falha em uma partição não cancela as
outras, mas impede aprovação da workflow inteira.

`python scripts/run_ci_tests.py --shard 0`, `--shard 1`, `--shard 2` e `--shard 3`
coletam toda a suíte e selecionam por SHA256 do caminho canônico do arquivo.
Todos os casos de um arquivo permanecem juntos. Quatro arquivos pesados estão
fixados em `run_ci_tests.PINNED`: lifecycle do servidor e coordenador identity0,
lifecycle do cliente1 e coordenador diagnóstico3.

A run41659669266 com três partições atingiu18min nos jobs0/1;2 e React passaram.
Grupo1 chegou a1077passed/1skip em1074,18s de pytest, mas o job excedeu o limite
incluindo setup/teardown. O arranjo atual distribui essa carga sem aumentar
concorrência/timeout ou omitir casos. Na run41709790455, os grupos0/1/3 passaram
em528,03s/852,44s/630,61s de pytest; o grupo2 excedeu18min incluindo setup.
O coordenador identity foi movido inteiro do2 para a capacidade livre do0.
A aprovação desse ajuste depende da CI real, não das durações anteriores.

Validação do marco PDF de05/11: [run42100930151](https://github.com/Buraddomoon/AEGIS/actions/runs/42100930151)
SUCCESS no commitefb2e6d, incluindo PDFs. **2.982 testes Python passaram e oito
inspeções nativas opcionais foram puladas**; React:83 testes/13 arquivos. Essa
execução não valida o código novo do resumo executivo de09/11; a rodada atual e
o estado de implantação estão registrados no [checkpoint](../PROGRESS.md).

Resumo executivo09/11: [run42628841047](https://github.com/Buraddomoon/AEGIS/actions/runs/42628841047)
SUCCESS no commit26605ff: **3.025Python aprovados/8skips opcionais** e83React.
Quatro partições executadas, sem exclusões novas; inclui43novos casos de resumo,
parser e API. E2E Firefox local validou4runs/16testesDemo/3PDFs, zeroerrosJS.
Diferenças posteriores: Markdown e captura documentalPNG, sem mudanças nos inputs
executáveis. A implantação e os limites da verificação estão no checkpoint.

Cada arquivo pertence exatamente a uma partição. Adições/ordenação não movem
arquivos existentes; mudar SHARDS/PINNED exige evidência e conferência da união.
Shard inválido/vazio, arquivo fora de tests ou PYTEST_ADDOPTS herdado impedem
sucesso. CLI não aceita filtros/ignore; `--collect-only` confere a seleção.
Cinco coletas independentes conferiram **2990=775+682+748+785**, sem omissões,
extras ou repetição de nodeIDs. Coleta não significa execução aprovada.

Localmente, executar os quatro comandos **em sequência**, nunca junto de outra
suíte PG/Redis15. `make test`/pytest normal permanecem completos e sem partição.
Conferir conclusão dos quatro jobs Python e do React. IDs de dois casos UUID
do diário são fixos para comparar coletas entre processos, sem mudar dados.

Referências: [hook de coleta pytest](https://docs.pytest.org/en/stable/reference/reference.html#pytest.hookspec.pytest_collection_modifyitems)
e [matriz GitHub Actions](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/run-job-variations).

## Execução local

Snapshots automáticos: `pytest tests/test_scheduled_report_storage.py tests/test_scheduled_reports.py tests/test_scheduled_report_api.py tests/test_recovery_reconciliation.py -q`.
Cobrem upgrade, constraints, publicação concorrente, rollback, backoff, fonte/par,
reaprovação, ausência legada, estado terminal, contexto, hash, permissões e PDF.
Frontend: `scheduled-reports.test.tsx`; E2E usa duas ocorrências com cadência real
de60s e confere snapshots congelados após edição Sigma, PDF automático e tela390px.
Fechamento10/11 na fonte0609ad2:3060passaram/2skips opcionais, complementando
grupo1 no GitHub com grupos0/2/3 locais sequenciais pelo mesmo particionador,
sem filtros. React88/14arquivos; E2E5runs/20Demo/2snapshots/4PDFs/zeroerrosJS.
Workflow42671146994 integral permanece failure por erro interno; não chamar esse
resultado misto de CI verde. Contagens/tempos e implantação constam no PROGRESS.

PDF: `pytest tests/test_pdf_reporting.py tests/test_pdf_api.py -q` lê documentos
gerados com parser independente e exercita a API sobre PostgreSQL real.
`test_reporting_summary.py` cobre todos os estados de pai/filho, ausência de
denominador, zero real e preservação dos dados/hash. Parser e API também conferem
resumo HTML/PDF, rejeição de resumo adulterado, fila/cancelamento/cleanup falho e
concordância com cobertura após o worker. O E2E confere os números do resumo JSON
individual além de baixar os três PDFs.
`pdf-downloads.test.tsx` verifica o download e erros; `make e2e` inclui execução,
cobertura e comparação em PDF no Firefox. Artefatos ficam em `.local/e2e`.
Defina `AEGIS_E2E_SCREENSHOTS` para direcionar capturas a diretório privado ao
iterar sem regenerar a galeria versionada. [Limites](../operations/pdf-reports.md).

`make infra` é pré-requisito dos testes de integração. `make test-unit` não exige serviços. `make test` roda pytest e Vitest; `make lint` verifica Ruff/format, mypy do domínio e TypeScript/Prettier; `make build` constrói a SPA.

PostgreSQL real é usado com um schema aleatório por sessão. A fixture aplica Alembic e trunca apenas tabelas desse schema entre testes, removendo o schema criado ao finalizar. Redis utiliza DB 15 nos testes de API, com chaves somente do namespace ÆGIS. Não usar Redis DB 14/15 para dados importantes no ambiente de desenvolvimento.

Não executar simultaneamente duas suítes de integração compartilhando DB15.
Fixtures usam schemas/bancos aleatórios próprios e desabilitam somente
autovacuum de suas tabelas descartáveis, antes do seed, para não disputar locks
NOWAIT com manutenção de fundo. Nenhuma configuração do banco ativo muda;
produção conserva NOWAIT e autovacuum. Testes de conflitos explícitos continuam
usando conexões/escritores concorrentes reais.

Suíte cobre identidade/CSRF/RBAC, ausência de segredos nas respostas, limite de payload/login, aprovação e alteração de escopo, estado, concorrência de claim/entrega, cancelamento, timeout, cleanup, recuperação, classificação/correlação, persistência, duplicação, relatório HTML seguro, versão Sigma, YAML inseguro, pinning TLS, paginação Wazuh e upgrade de banco populado. Agendamentos cobrem grant original, limite persistente, expiração, busy, atraso, rollback, dispatcher concorrente, pausa/retomada, revogação ativa com cleanup e alterações de autorização/escopo.

## E2E real

`make e2e` constrói a aplicação, cria um schema descartável, aplica migrações e seed, cria administrador com senha aleatória em memória, inicia API/worker separados e utiliza Puppeteer Core com o Firefox do host. Nenhum navegador é instalado automaticamente. Variáveis opcionais: `AEGIS_BROWSER=chrome`, `AEGIS_BROWSER_PATH=/caminho/navegador`. Não desabilitar sandbox ou certificados para passar o teste.

Fluxo: login → catálogo → campanha → revisão/aprovação → início → worker → eventos/evidências → exportação → nova solicitação → nova aprovação → comparação → indicadores → criação e aprovação de agendamento → ocorrência automática no worker → relatório com grant de origem → páginas auxiliares → viewport móvel. O script valida respostas reais e produz `docs/images/*.png`. Schemas e processos do teste são removidos em finally; logs ficam em `.local/e2e/`, ignorados pelo Git. Capturas não contêm credenciais.

Fixtures Wazuh usam `httpx.MockTransport`, sem rede, e representam testes de contrato escritos manualmente, com identificadores fictícios; não comprovam integração real. Testes de componentes podem simular respostas para estados vazios/erro, enquanto o fluxo E2E não usa mocks.

## Resultado inicial observado

Na primeira rodada ampliada: 52 testes backend passaram; 3 testes frontend passaram; E2E Firefox concluiu 2 runs / 8 testes sintéticos com zero erros JavaScript. Docker build e Compose completo foram executados, health ready retornou database/redis true, runtime confirmou `aegis_app` sem superuser e sem UPDATE em auditoria. Consulte `docs/PROGRESS.md` para a validação final mais recente e limitações.

Existe aviso de depreciação do upstream Starlette para o transporte httpx de TestClient; os testes executam com sucesso, sem ocultar o aviso. Migração para httpx2 poderá ser avaliada separadamente.

## Catálogo ATT&CK controlado

`pytest tests/test_attack_document.py tests/test_attack_artifacts.py
tests/test_attack_publication.py tests/test_attack_cli.py tests/test_attack_api.py
-q` cobre perfil/membros/flags/grafo/identidades, JSON ambíguo, limites, transporte
HTTP simulado incluindo headers lentos/cancelamento, arquivos privados/links,
renormalização/integridade, publicação PostgreSQL transacional, stale plans,
ator/downgrade/licença/drift/concorrência/rollback e adoção legada conhecida.
Fixtures reduzidas e baseline19.2 são sintéticas, sem pretensão de serem releases
oficiais. API/worker preservam relatório, separam releases e recusam scopes antigos
antes de efeitos. Permissões SQL reais cobertas pelo ciclo runtime recuperado.

UI testa paginação vinculada e recusa mistura/duplicação/incompletude,
filtros de ciclo de vida, histórico pesquisável e recarga após troca da release.
E2E Firefox consulta proveniência e abre/pesquisa snapshot real da API antes de
campanha/worker/relatórios, sem mocks; captura `attack-catalog.png` é do snapshot
inicial distribuído. A publicação oficial completa foi verificada separadamente
com a CLI/candidato real e dois ciclos sintéticos, sem acessar Linux/Wazuh.
[Recibos e limites](../evidence/attack-catalog-2026-10-23/README.md).

Marcação final:655Python/43frontend e lint passaram; build e E2E passaram,71casos
de recuperação foram repetidos após tornar a fixture determinística. Consulte
PROGRESS para o resultado remoto e checks finais; não somar casos repetidos como
novos testes. O E2E usa Redis14; o ensaio oficial isolado usou13, com limpeza de
chaves próprias. Nenhuma dessas bases deve guardar dados importantes.

Recuperação em quarentena: `make test-recovery` inclui rotas isoladas, token
independente, bloqueio dos entrypoints, drift de permissões/revisão e erros de
create/boot/cleanup. Testes de API criam banco e papel PostgreSQL aleatórios,
aplicam migrations/seed nesse banco e removem somente esses recursos ao terminar.
Exigem conta administrativa de desenvolvimento (como a da CI); não alterar grants
PUBLIC no banco ativo para passar testes. Verificam permissões reais incluindo
tentativas em READ WRITE; sessões/filas/reservas restauradas permanecem intactas.
`make verify-recovered-app` é ensaio operacional Demo explícito com imagem local
e backup confiável, fora dos testes padrão/CI; não inicia laboratórios reais.

Reconciliação: `make test-recovery` inclui banco/papel temporários reais para
transação, drift de dados/estrutura, locks concorrentes, idempotência, preservação
de timestamps/histórico e rollback por falha final/trigger. A fixture substitui
somente DB/usuário fixos pelo destino aleatório de teste; recusa do destino
original e ensaio Docker verificam as guardas de implantação. Mocks de CLI
cobrem ownership/rede/mounts/portas, stdin privado, aplicação/boot/cleanup sem
falso recibo. Histórico não satisfaz binding atual de ID/hash e filhos pendentes
bloqueiam review. `make reconcile-demo-backup BACKUP_ID=...` é opt-in e utiliza
somente um clone novo; nunca faz reconciliação no Demo em uso nem inicia workers.

Ciclo recuperado: make test-recovery inclui API/worker sobre PostgreSQL real com
role runtime temporário próprio, sem acesso à baseline privada ou DELETE em
histórico imutável. Fixtures trocam somente nomes de implantação por DB/role
aleatórios; nunca alteram aegis_app do ambiente em uso. Redis DB15, casos seriais,
limpeza só de chaves próprias. O callback de teste processa a fila pelo worker;
make verify-recovered-cycle valida separadamente processos Docker reais.
Mocks de Docker cobrem create antes/depois, start, probe, fechamento, ownership,
cleanup/retenção de dependências e ausência de segredo em argv/intents.

## Marco de agendamento Demo

Na rodada ampliada: **85 testes Python** e **5 testes frontend** passaram; E2E Firefox concluiu **3 runs / 12 testes sintéticos**, incluindo agendamento automático, com zero erros JavaScript. O smoke Compose inclui run manual e agendada, verificação de grant, relatório e revogação usando API/worker com papel SQL restrito. Consulte PROGRESS para comandos e CI final.

## Runner Linux independente

`make test-runner` verifica protocolo, filesystem, supervisor, journal, cliente/servidor, TLS real em loopback, morte do pai e isolamento de configuração. Não inicia containers. Fixtures de software criam somente arquivos/processos fixos em diretórios pytest; o programa bloqueante usado em timeout não existe na allowlist runtime. O teste PDEATHSIG utiliza um subreaper separado e recolhe seus próprios filhos.

`make lab-smoke` é um ensaio **real opt-in**, exige autorização e container previamente iniciado; não integra `make test` nem CI. O ensaio de 2026-10-21 foi autorizado explicitamente e seu resultado está em PROGRESS. Nenhum Wazuh externo foi acessado.

## Recortes e relatórios — marco2026-10-26

`test_analytics_selection/queries/api` e `test_analysis_export` cobrem período/
fuso/legado/release, snapshot coerente com conclusão concorrente, SQL read-only,
cap sem truncamento, hash/export/escape/misto/RBAC e comparabilidade incompleta.
UI `coverage-filters.test.tsx` testa paginação/races, filtros pendentes, export
preso ao hash e refetch com erro após comparação. E2E valida exports reais e
período/legado, com12capturas. Final688Python/53frontend, lint/build/CI aprovados;
[evidência e limites](../evidence/coverage-reports-2026-10-26/README.md).
Snapshot_at é metadado de consulta: invariâncias comparam todos os outros campos,
sem enfraquecer verificações de métricas, escopos, relatórios ou auditoria.

## Campanhas Linux integradas

`tests/test_linux_campaigns.py` exercita API/worker/PostgreSQL reais com runner de fixture em diretório pytest e transporte HTTP local de teste; mTLS real é coberto separadamente no transporte e no ensaio Docker. Abrange aprovação segregada, confirmação real, binding/usuários/allowlist revogados, preflight vencido, agendamento recusado, recibos, indicadores/relatórios por modo, crash/quarentena, geração e respostas perdidas em prepare/start/cleanup e rollback após cleanup remoto. Recuperações concorrentes devem produzir um sucesso e um conflito.

`make linux-platform-smoke` é opt-in real e não faz parte de make test/CI. Requer autorização específica do escopo em labs/linux/README.md. O ensaio integrado de 2026-10-21 executou uma única campanha. Falha inicial da captura opcional por falta de espera pelo formulário foi corrigida; apenas o histórico foi reaberto com conta temporária de visualização, sem novo marcador. As três contas temporárias foram desativadas e o stack próprio encerrado.

## Coleta Wazuh preparada sem SIEM

`make test-wazuh` cobre contrato de Search/Scroll, shards/total/paginação, ausência de índice e permissão, agente errado incluindo UUID interno, ingestão atrasada e janela completa, deduplicação/conflitos, cancelamento/HTTP lento e TLS real contra fixture HTTPS loopback. Fixture altera somente a conexão do backend de teste para loopback, mantendo IP aprovado e SNI/TLS do provider de produção; CA errada e hostname incompatível são recusados. Nenhum Wazuh é instalado. Campanhas usam PostgreSQL/worker/runner de fixture descartável; seus DETECTED são resultado de contrato, não evidência externa. Observador é testado contra Workspace real com UUID.hex e links/FIFO/conteúdo inválido recusados. UI cobre configuração ausente, revisão, admin/viewer e laboratório revogado.

`make test-wazuh-preparation` testa recursos insuficientes sem iniciar/download,
configuração privada e ausência de segredos na saída, certificados reais com SAN
e DN compatíveis, Compose renderizado com redes/mounts/credenciais separados,
ambiente externo sem sobrescrever destino, segredo apenas stdin no contrato da
ferramenta de hash e encerramento sem remoção de volumes. Log real em filesystem:
fsync/restart/dedupe, conflito da mesma execução, limite, escritor exclusivo,
links/FIFO/permissões e linha parcial. O hash tool é simulado nesse teste: isso não
valida BCrypt ou a imagem oficial. Nenhum Wazuh sobe na CI.

O mesmo target inclui `test_wazuh_runtime_inspection.py`: snapshots Docker
explicitamente fictícios, com mutações de portas, socket Docker, mounts RO/RW,
volumes de outro projeto, namespaces do host, usuário root, rede extra, membro
externo, imagem sem digest, ausência de limites e saúde/migração incompletas.
Testa também que o coletor só usa ps/ls/inspect no daemon local e no projeto exato,
omite Config.Env e não expõe erros/paths brutos. `make wazuh-lab-inspect` é somente
leitura e retorna exit1 se o projeto não existe. Esses testes não validam um
runtime Wazuh nem substituem a inspeção das permissões/mounts dentro do container.

O ensaio [real documentado](../../labs/wazuh/ASSAY.md) passou pelo preflight e foi
executado e encerrado em 2026-10-22. `check-rule` foi verificado com log sintético
no sandbox wazuh-logtest; a ingestão real foi conferida separadamente no ensaio.
A autorização foi consumida e não permite iniciar novamente o laboratório.

## Ensaio Wazuh real registrado em 2026-10-22

O único ensaio autorizado foi executado: uma campanha, marcador de 43 bytes,
alerta Wazuh original 100200, COMPLETED/DETECTED/CLEANED com synthetic=false.
[Artefatos, hashes e limites](../evidence/wazuh-2026-10-22/README.md). Laboratório
revogado, contas desativadas, containers/redes encerrados e volumes preservados.
Essa autorização foi consumida; nenhum teste padrão inicia esse stack ou efeito.

`tests/test_wazuh_assay_guard.py` usa HTTP de fixture para conferir ordem durável
de START_INTENT, um único start, ausência de retry em resposta ambígua, recusa de
histórico prévio, revogação e retenção de credenciais para recuperação. Credenciais
temporárias são removidas somente após desativação confirmada. Faz parte de
`make test-wazuh-preparation`; não executa marcador real.

`pytest tests/test_wazuh_recorded_assay.py -q` verifica os artefatos gravados,
normalização do schema real e recusa de identidade/regra alteradas, sem serviços
ou acesso ao SIEM. Esse reprocessamento offline não equivale a nova coleta real.
Na rodada do marco Wazuh: make test, **311 Python e 14 frontend passaram**; lint e CI aprovados.
Não foi repetido E2E de navegador nem criado screenshot Wazuh nesta rodada.

Revisões Sigma/teste: `pytest tests/test_rule_links.py tests/test_coverage_comparison.py tests/test_migrations.py -q` verifica revisões concorrentes/obsoletas, RBAC/CSRF, imutabilidade no banco, invalidação de início/agendamento, migração populada e comparação histórica. `npm --prefix apps/web test` cobre payload confirmado versus atualização de cache e resposta atrasada da comparação. `make e2e` inclui importar/revisar/versionar/retirar vínculos e prova de relatório histórico idêntico, somente Demo sintético. `make smoke` confere também privilégios SQL/trigger no papel runtime. Nada inicia ou repete Wazuh.

Análise estática Sigma: `pytest tests/test_sigma_analysis.py -q` inclui parser/condições, fatos, checks, versões históricas, hash divergente, RBAC, rate limit, limites de seleções/condições e processo novo com audit hook que recusa importação de DiskCache, rede e gravações. `sigma-analysis.test.tsx` cobre versões/erro/hash e resposta atrasada. E2E Firefox consulta versões com/sem achados, sem alterar o relatório anterior. `make smoke` usa a imagem implantada com papel SQL runtime para importar uma regra demonstrativa e consultar sua análise; `make audit` exercita parsing/análise e preserva a ocorrência transitiva revisada. Regressões de expansão e filter/correlation/action substituem SigmaCollection por função proibida e provam que o parser não é chamado para entrada fora do escopo/orçamento, sem expandir payloads perigosos.

Preparação Sigma: `pytest tests/test_sigma_readiness.py tests/test_sigma_analysis.py -q` exercita constraints publicadas versus runtime, perfil/paths do alerta gravado, campos ausentes/logsource/keywords, história de versões, sessão/viewer, hash, rate limit e metadados ausentes/malformados. Guard offline em processo novo também chama assess, recusando cache/rede/gravação. UI sigma-readiness.test.tsx cobre histórico, erro/vazio e identidade/perfil divergentes. Firefox E2E inclui regra genérica não mapeada e exemplo candidato mapeado com conversão bloqueada; relatório anterior idêntico. Smoke Compose verifica essas APIs no papel SQL runtime. Não há backend ou pipeline executado.


Recuperação: `make test-recovery` verifica inventário/estrutura em PostgreSQL real,
hashes internos, snapshot exportado excluindo alterações posteriores, roundtrip
de constraints e retenção somente leitura. Guardas da CLI usam mocks de Docker
para falha de start/restore/comparação/ownership/cleanup, rejeição de dump alterado,
permissões e symlinks. `make test` inclui esses testes, sem iniciar clones ou labs.
O ensaio operacional `make backup-demo` seguido de `make verify-backup BACKUP_ID=...`
é local e explícito; cria só PostgreSQL offline e compara o dump real. Não é
executado pelo CI nem testa boot de API/worker recuperados. Ver [procedimento](../operations/backup-recovery.md).

As suítes locais compartilham Redis DB15 e limpam seus contadores entre casos.
Não executar dois processos pytest/E2E com essa mesma configuração em paralelo.
Schemas PostgreSQL são exclusivos por processo, mas isso não isola Redis. Uma
rodada deste marco confirmou essa interferência no teste de rate limit; executar
a suíte completa sozinha, sem reduzir limites ou alterar o controle da aplicação.

## Backups cifrados — marco2026-10-26

`test_backup_vault.py` usa pyrage real (21casos), sem Docker: streaming, bytes
originais, corrupção/final/truncamento/extra, chave/hash errados, corrida in-place,
limites, ownership/links/FIFO, publicação exclusiva e retenção read-only com
snapshots distintos/verificados. Subprocesso impede import opcional na API/worker.
Cinco casos novos de CLI provam que verify-sealed não usa dump/banco fonte, remove
staging em falha e só publica recibo após restore/cleanup. Mocks não provam Docker.

make setup instala a dependência dev fixada por hash; operadores podem usar
make backup-tools para o extra isolado. requirements.lock da aplicação não muda;
a auditoria abrange requirements-backup.lock, sem ocultar advisory existente.
`make test-recovery` inclui os casos. Não executar duas suítes Redis15 em paralelo.
[Restore real local registrado](../evidence/encrypted-backups-2026-10-26/README.md):
32tabelas/3.169linhas a partir da cópia cifrada, origem intacta e cleanup aprovado.
Sem E2E navegador novo ou Linux/Wazuh; essa entrega só acrescenta ferramentas host.

## Consolidação de entrega — 2026-10-26

`test_init_env.py` cobre configuração privada/aleatória/idempotente, preservação
do histórico, recusa de segredos vazios/exemplos/duplicados, links/FIFO/mode/limites,
UTF-8 inválido e concorrência. Não usa `.env` real. `test_repository_checks.py`
exercita índices Git descartáveis, segredos redigidos, arquivo seguro só no worktree
e nomes com newline. `test_release_check.py` usa Git real temporário para versões,
locks, destinos ausentes/escape/esquema de URL, PNG inválido e leitura do índice.

`make release-check` só lê o índice; adicione previamente os arquivos revisados.
Confere metadados/links inline locais/cabeçalhos PNG e padrões, sem serviços/rede.
Não valida âncoras/links externos, procedência de pixels ou ausência de segredos;
não substitui `make test`, `make audit` ou ensaio de instalação. CI source-review
aplica esse check a documentação/metadados sem instalar o stack. Resultados da
suíte e CI desta consolidação em [PROGRESS](../PROGRESS.md).

## Prévia Sigma — 2026-10-26

`test_sigma_mapping.py`: pipeline oficial real, igualdade de valores/condições,
listas/AND/OR/NOT, hash completo, subconjunto recusado antes do parser/pipeline,
limites, drift e falha de invariância. Processo novo com audit hook recusa imports
cache/backend, rede, subprocesso e gravações; loaders de pipeline são proibidos.
`test_sigma_mapping_api.py`: PostgreSQL/API, histórico imutável, RBAC, rate limit,
Redis indisponível, perfil/SHA/version drift e erro sem echo. Nenhum SIEM consultado.

`sigma-mapping.test.tsx`: ação explícita, antes/depois, unsupported, contexto/flags
incompatíveis, refetch com erro e resposta atrasada. E2E Firefox acrescenta a prévia
ao ciclo Demo, confere os dois objetos de detection e relatório antigo idêntico.
Contagens finais, CI e evidência em PROGRESS; não confundir teste com conversão SIEM.

## Preparação offline da PKI do runner

Planejamento de ativação: `make test-runner-activation` executa os testes de
`test_runner_activation_metadata.py` e `test_runner_activation_plan.py`. Fixtures
de daemon cobrem queries/IDs/labels/consumidores/arquitetura/UID; filhos Python
curtos verificam timeout/limite somado de stdout+stderr, kill/reap e ambiente sem
DOCKER_HOST/config/proxies herdados. PKI real em temporários verifica hash/identidade,
drift, política exata/flags, TTL antes/depois, proteção de arquivos, fsync interrompido
e preservação de planos anteriores. Nenhum container/banco/journal/SIEM é iniciado.
Uma consulta real de metadados é evidência separada da forma das projeções; não
comprova conteúdo do volume, imagem confiável, mTLS de laboratório ou ativação.
[Contrato operacional](../operations/runner-pki-activation.md).

O mesmo target inclui `test_runner_activation_intents.py`: diretórios temporários,
eventos/ownership/transições, fsync interrompido, hashchain/retomada, lock concorrente
e substituído, histórico parcial/unsafe, limites e recursos proibidos. Regressões
recusam dependentes novos durante/depois da remoção, antes/depois de resume; estado
em memória não sobrepõe o histórico. Processo novo proíbe rede/processos/segredos
no import. Esses casos não consultam Docker nem criam recursos de laboratório.

Também inclui `test_runner_activation_ownership.py`: fixtures de containers/redes
presentes/ausentes, colisão/rename/labels/ID histórico, listas repetidas/drift,
estado parcial, projeções limitadas e catálogo de consultas sem mutações. Não
assumir AND de múltiplos filtros label nem tratar falha de inspect como ausência.
Esses testes não comprovaram templates em objetos reais de ativação; nenhum foi
criado para esse fim. Executor compartilhado já tem testes de timeout/limite/env.

`make test-runner-pki` executa 52 casos de geração, inspeção, preparação,
integridade, limites, drift, tempo, SAN/EKU, pares e fsync/retry. Três desses
casos usam TLS real de echo em loopback, aceitando o novo par e recusando
confiança/cliente antigos. Processo novo com audit hook recusa rede, arquivos
privados da origem e importações de banco/worker/runner. Não representa sandbox
contra root nem ensaio de laboratório; não inicia API, runner, marcador ou Wazuh.
Scanner do repositório também recusa arquivos .key. Consulte
[operação PKI](../operations/runner-pki.md).

## Revisão persistida do vínculo — 2026-10-27

`make test-binding-review`: 48 casos PostgreSQL em schema descartável, com cliente
runner proibido. Estados desconhecidos, pais/filhos pendentes, isolamento entre
laboratórios, cleanup ausente/corrompido, hashes/spec/geração/recibos/identidades,
limites, RBAC e ausência de mutações. GET prova READ ONLY/REPEATABLE READ; as três
mutações revalidam após um GET positivo. Teste concorrente real mantém revogação
sob lock e prova que nova solicitação aguarda e rejeita a leitura antiga.

`binding-review.test.tsx`: 13 casos para bloqueios, denominador da revisão
incompleta, consulta GET, acesso administrativo, flags/contexto contraditórios e
sucesso cacheado ocultado após erro. Nenhuma operação do laboratório é acionada.

Rodada completa antes dos cinco últimos casos adicionais: **882 Python** em314,96s
e **79 React** em3,93s. A suíte de revisão foi repetida depois: **48 passaram** em
33,20s, incluindo esses cinco; total de887 casos Python distintos exercitados.
O aviso conhecido Starlette/TestClient-httpx permanece. E2E Firefox Demo com API/
worker/PostgreSQL reais: PASS,4runs/16testes/zero browserErrors; build aprovado.
Não é ensaio Linux/Wazuh nem prova browser da ativação. Capturas dessa rodada
ficam privadas; imagens históricas publicadas preservadas. Estado final em
[PROGRESS](../PROGRESS.md).

CI bdb31c1 aprovado:883 Python passaram/quatro opcionais Docker pulados,79 React,
lint/tipos/build/auditoria. Inclui os cinco casos adicionais em uma rodada única;
advisory DiskCache conhecido continua revisado/visível, não ocultado.
[Execução40513069341](https://github.com/Buraddomoon/AEGIS/actions/runs/40513069341).

## Continuidade do diário e provas persistidas — 2026-10-27

`make test-runner-continuity` executa três arquivos, sem iniciar Linux/Wazuh:

- `test_runner_journal_continuity.py`: SQLite real em temporários, schema do writer,
  origem imutável, lock/arquivos/limites/identidade, jobs/recibos/gerações/eventos,
  WAL confirmado/incompleto/corrompido, SHM ausente reconstruído só no scratch,
  inventário independente do layout, timeout/cleanup e SQL authorizer restrito.
  Regressão com Runner real usa somente prepare e intent RUNNING, sem start:
  reinício → falha de cleanup → retry; conta o restart implícito preservando eventos.
- `test_runner_persisted_review.py`: PostgreSQL/schema descartável, readonly/isolation/
  timeout reais e tentativa DML rejeitada pelo servidor; binding/IDs/revogação/
  pendências/histórico/provas. Bundle completo decodificado e combinado a SQLite
  temporário; nenhuma chamada ao runner, Docker ou banco Linux original.
- `test_runner_journal_probe.py`: stdin/hash/limites/duplicatas/JSON inválido, caminho
  fixo, saída sem conteúdo de jobs e import em processo novo sem settings/engine/
  servidor, arquivos de segredo, rede ou subprocessos. CLI help não inicia probe.

PG/Redis de desenvolvimento devem estar configurados como no restante dos testes;
Redis DB15 é reservado pela fixture comum, sem executar outra suíte de integração
simultaneamente. Contagens finais/CI no PROGRESS; o aviso upstream de TestClient
permanece visível. Testes não comprovam volume original, mounts Docker ou ativação.

## Runtime/resultado/cleanup dos probes — 2026-10-27

`make test-runner-activation` inclui:

- `test_runner_activation_probe_runtime.py`: receita fechada, limites efetivos,
  mount read-only/nocopy, namespaces, env sem valores/duplicatas/loader, identidade
  e ownership repetido. Um caso opcional parseia o template no DemoAPI **existente**;
  daemon/API ausentes resultam em skip. Nunca criar recursos para passar o teste,
  nem interpretar metadados do Demo como runtime aprovado para o probe.
- `test_runner_activation_intents.py`: start intent exclusivo de probe observado,
  hashes de receita/gates/bundle e recusa de replay antes/depois de retomada.
- `test_runner_activation_cleanup.py`: intents reais em temporários e daemon
  simulado, incluindo API incerta/dependências retidas, erro com efeito ambíguo,
  ID descoberto após create incerto, daemon/bytes duráveis alterados, fsync falho,
  ausência final alterada e catálogo sem force/volumes/start/exec/global delete.
- `test_runner_activation_probe_result.py`: saída real do probe sobre SQLite
  temporário, hash/identidade/descritor/flags/contagens, resposta inválida e
  comparação de inventário completo. Não autentica origem física/imagem.

O driver concreto de cleanup nunca é chamado pelos testes; somente o método
interno `_execute` substituído por fixture. Não há target/CLI de lifecycle novo.
Contagens/CI finais estão no PROGRESS; testes não autorizam ensaio Linux/Wazuh.

Lifecycle de probes: o target também inclui `test_runner_activation_transport.py`
e `test_runner_activation_probe_lifecycle.py`. Transporte usa filhos Python locais
pequenos, entrada até4MiB, leitura/escrita concorrentes, timeout/overflow/EOF e
kill-reap. Nenhum desses filhos é Docker ou inicia o laboratório. Lifecycle usa
daemon fixtures e saída real do probe sobre SQLite temporário; valida ordem
durável, gate ausente/stale/alterado, falha antes/depois de create, start ambíguo,
resultado inválido, cleanup falho e KeyboardInterrupt. Collisão antes de create
fica em CONFLICT persistido e não pode ser removida por cleanup posterior.
Testes de cleanup selecionado provam que o intent pai segue aberto e dependências
continuam protegidas. A função interna não expõe CLI apply e exige um coordenador
confiável real para computar gates; JSON de fixture não é autorização de ensaio.

Metadados ativos: `test_runner_activation_active_metadata.py` e
`test_runner_activation_active_plan.py` juntam daemon fixtures/intents temporários
e PKI real descartável. Cobrem membros/consumidores extras, fontes alteradas,
estado/labels/imagens, snapshots repetidos, prazo inclusive IO final, SHA/ID do
plano/intent, PKI/Compose e expiração após últimas consultas. Recheck público
continua recusando projeto ocupado. Não leem volumes nem consultam SQL de lab.

Leitor PostgreSQL: `test_runner_persisted_probe.py` usa perfis de conexão em
fixtures e schema/histórico PostgreSQL real descartável. Testa input/contexto/
senhas privadas, env libpq, perfil fixo/role, types/nullability/RLS/views/herança,
mesma sessão/backend/snapshot e DDL concorrente bloqueado. Metadados alterados em
schemas aleatórios são revertidos; child de herança criado pelo teste é removido.
Herança anexada após o guard não amplia leituras ONLY. `test_runner_persisted_review`
verifica também que o hook não pode escrever (SQLSTATE25006). Endpoint/netns de
produção continuam só fixtures, sem original Linux. `test-runner-continuity`
inclui o novo arquivo; não executar junto de outra suíte PG/Redis15.

Transporte privado também testa cap4MiB para provas, stderr contado e overflow/
kill-reap; metadata continua com64KiB por padrão e limites arbitrários são recusados.
Esses filhos são Python local com bytes sintéticos, nunca Docker ou dados reais.

Leitores e servidor PostgreSQL do harness: `make test-runner-activation` inclui
`test_runner_activation_database_{runtime,result,lifecycle,policy,server,inspection}`.
Os testes usam intents/arquivos privados/SQLite temporários e daemon/engine fixtures.
Exercitam gates/contexto/identidade, senha em stdin, cap16KiB/4MiB, captura exclusiva,
fsync/reload, cleanup/collision/interrupção e retenção do DB. Não somar rodadas
sobrepostas como casos únicos. A política HBA é só arquivo local, não prova auth.

O teste opcional de inspection consulta somente ps/inspect da imagem e do DB Demo
já existentes (labels exatas aegis/db); sem objetos, SQL ou startup. Recusa campos
opcionais inseguros e expõe ambiente apenas como chave/booleano, nunca valor.
Config.User omitido na imagem é aceito; runtime ainda exige70:70. GOSU_VERSION e
DOCKER_PG_LLVM_DEPS são metadados oficiais fechados, não prefixos de env liberados.
Ausência do Demo/daemon significa skip; fixtures e projeção não provam o Lab real.

## Preparação das redes e PKI Wazuh — #149/#6

`make test-wazuh-preparation` inclui duas execuções sequenciais: os contratos
anteriores de preparação/inspeção/observador e os novos casos de perfil fixo,
transição explícita, PKI e plano/rollback. Só arquivos temporários, Compose
renderizado e TLS de echo em loopback, sem startup do laboratório. A transição de
serviços usa manifesto `/2`; origem e manifesto legados permanecem intactos.
`make wazuh-network-preflight` consulta20redes/61rotas na observação12/11, sem
sobreposição nas duas faixas ADR0034; repetir antes de criação futura, sem reserva.

Validação final local #152:114+84aprovações de preparação e60 no target
`make test-wazuh`; conjuntos sobrepostos. Integração usou a infraestrutura PG/Redis
já existente, schemas descartáveis/DB15 e execução sequencial. A configuração
inicial deste checkout não autenticava no PG; seleção apenas no ambiente do
processo resolveu o problema, sem modificar contas/grants/arquivos. `make lint`
completo passou. Os resultados não comprovam TLS/ACL/agente Wazuh reais nem
implantação. Esses eram os limites da preparação offline; o
[ensaio real posterior da #57](../evidence/wazuh-tls-2026-11-12/VERIFIED.md) foi
autorizado separadamente, verificado e encerrado.

`make test-wazuh-tls-review`:114aprovações finais. Inclui escopo mínimo com
volumes externos, probe de GETs fixos/CA/SNI/fingerprint e negativas de ACL,
prontidão independente do agente/API de gestão e identificação do comando do
leitor apesar de label de build herdado. Fixtures/Compose/TLS real de loopback,
sem startup Wazuh. Aviso conhecido Starlette/httpx. O helper de identidade foi
também aplicado offline ao runtime salvo; mounts/limites/hashes são checks
separados. Testes automatizados não substituem o ensaio nativo do relatório.

## Relações ATT&CK e telemetria de referência — #20

O conjunto de catálogo inclui `tests/test_attack_context.py`: STIX sintético
reduzido com caminhos de estratégia/analítica/componente/log, campos ausentes,
referências inválidas, legado, IDs/flags, perfil `/1` preservado, enriquecimento
sem rede e migração com histórico. Integração PG/schema descartável e Redis15
verifica modo/release, zero fontes sem eventos, ausência de herança de cobertura,
publicação host-only e JSON/HTML/PDF históricos idênticos. Executar em sequência:

```sh
.venv/bin/pytest tests/test_attack_context.py tests/test_attack_review.py tests/test_attack_api.py tests/test_attack_publication.py tests/test_attack_cli.py tests/test_attack_artifacts.py tests/test_attack_document.py tests/test_migrations.py -q --tb=short
.venv/bin/pytest tests/test_atomic_catalog.py tests/test_linux_campaign_preparation.py tests/test_wazuh_cycle_catalog.py -q --tb=short
npm --prefix apps/web test
make lint
make build
```

`technique-context.test.tsx` cobre navegação com filtros/modo/release mantidos,
fontes oficiais separadas dos eventos salvos, legado/ausência, erro e respostas
divergentes/atrasadas. Não aumenta o denominador nem a cobertura do pai.

O harness Firefox já existente tem a opção `--reference-context`, que enriquece
uma **cópia** de candidato oficial `/1` já disponível e não baixa fonte nova:

```sh
.venv/bin/python scripts/attack_review_e2e.py \
  --candidate-cache /CAMINHO/PRIVADO/attack-catalog \
  --candidate-id SHA256_EXATO_DO_CANDIDATO \
  --reference-context
```

Usa schema exclusivo com migração explícita, API/worker próprios em18786,
Redis15 sequencial, uma run Demo sintética e CLI real sobre a cópia. Firefox
exercita legado→revisão→apply host-only no schema descartável→contexto oficial,
pai/subtécnica, modo Linux vazio,1440px/390px e preservação byte a byte dos três
relatórios. Capturas/resumo privados ficam em `.local/attack-context/acceptance-*`;
falhas anteriores são retidas. Não inicia contêineres/labs nem migra originais.
