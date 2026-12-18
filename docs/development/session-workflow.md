# Trabalhar no ÆGIS em uma sessão nova

A issue fixada no topo da [lista de issues](https://github.com/Buraddomoon/AEGIS/issues)
é o mapa das entregas. As regras de issue, branch, commit e pull request estão em
[CONTRIBUTING.md](../../CONTRIBUTING.md). A conversa antiga não é requisito para desenvolver.

## Prompt para iniciar

```text
In the repository Buraddomoon/AEGIS, work only on issue #NUMBER.
Read CONTRIBUTING.md, AGENTS.md, the pinned map issue and the documents
and ADRs cited in the issue. Do not depend on earlier chat history.
Check that every blocking issue is closed.
Create the issue branch from origin/main, deliver only that scope, open the
pull request to main following the template, record the evidence and stop.
For an acceptance issue, record the SHA and the evidence index instead.
```

O mapa agrupa o produto inteiro; não deve ser solicitado como uma sessão de implementação.

## Contexto mínimo e leitura por assunto

1. `git status --short --branch` e a issue escolhida com seus bloqueadores.
2. `CONTRIBUTING.md`, `AGENTS.md` e este guia. Os arquivos técnicos de entrada estão na issue.
3. Abra só os ADRs/runbooks pertinentes. Para detalhe antigo, busque o assunto em
   [histórico técnico](agent-history-2026-11-10.md) ou [PROGRESS](../PROGRESS.md),
   sem ler os arquivos inteiros por padrão.
4. Confira o comportamento real: issue, roadmap e documentação são inventário,
   não substituem código/testes/artefatos atuais.

Issues novas são planas, sem pai/filho, com dependências em links nativos
*blocked by*. Cada issue leva uma branch própria saindo de `origin/main` e um
pull request para `main`; somente o dono faz o merge e fecha a issue depois do
SHA em `main`. Issues antigas mantêm a estrutura pai/filho com que foram criadas.
Comentários registram provas, bloqueios e handoff curto.

## Planejamento não é uma lista de defeitos do MVP

V0.3 agrupa estabilização/retomada de laboratório; V0.4, engenharia de detecção;
V0.5, operação/administração; V1.0, possibilidades futuras **opcionais**.
São milestones de planejamento, não versões publicadas ou datas prometidas.
O código continua0.2.0. Caldera/Windows/IA/SSO/distribuição/outros SIEMs não são
exigências novas para considerar o Demo demonstrável. Seguir P0→P1→P2 e os
bloqueadores da entrega escolhida; não puxar a próxima feature automaticamente.

## Estado de partida em10/11/2026

- Base remota a644838: documentação da transição Linux;44a494f encerrou
  relatórios automáticos. Fonte executável implantada dessa feature:0609ad2.
- Demo em localhost18780: autenticação/RBAC, campanhas/worker, catálogo ATT&CK,
  regras/vínculos/análise Sigma, coverage/comparação, agendamento, PDF e snapshots
  automáticos já entregues. Não reimplementar essas capacidades por falta do chat.
- Imagem Demo b8abe5e... e schema b7 conferidos;23runs antigas preservadas, sem
  reset de conta.3060Python/2skips por grupos complementares local/GitHub,88React
  e E2E5runs/20Demo/2snapshots/4PDFs. A CI integral42671146994 falhou por erro
  interno; esse resultado não é apresentado como workflow verde.
- Já houve Linux integrado21/10 e Wazuh22/10 reais, encerrados. Falta retomada sob
  PKI/rede renovadas, identidade nativa e ativação/binding. Autorizações antigas
  consumidas; novo ensaio exige pacote específico e aprovação humana.

## Alterações locais pausadas — não misturar com outra entrega

Na mesma máquina existem cinco arquivos de preparação parcial de rede, fora do
Git remoto em10/11. A primeira entrega do índice é responsável por revisá-los:

```text
scripts/init_linux_lab.py                         modificado
scripts/runner_pki.py                             modificado
tests/test_runner_pki_tls.py                      modificado
apps/api/aegis/lab_runner/network_profile.py       não rastreado
tests/test_linux_network_transition.py            não rastreado
```

Esses arquivos tiveram66testes locais aprovados, apenas PKI/generation/TLS e
transição. Isso não valida a troca completa: Compose/receitas/probe ainda usam
a faixa antiga. Não houve commit de implementação, build/start de Lab, candidato
real, marcador ou mudança na rede qasrc. Há patch textual/hash em comentário da
subissue de PKI para recuperar em clone novo, se necessário. Confira divergências
antes de aplicar; nunca sobrepor trabalho local. Uma sessão de outra issue deixa
esses arquivos intactos e não os inclui no seu commit.

Retomada menor: [subissue42 de PKI offline](https://github.com/Buraddomoon/AEGIS/issues/42).
O [conflito das duas redes Wazuh](https://github.com/Buraddomoon/AEGIS/issues/149)
é uma entrega separada: corrigir a faixa Linux não corrige automaticamente as
faixas172.30.89/90 do Wazuh, também contidas na qasrc. Nenhuma delas foi alterada.

## Concluir uma unidade

Para retomar especificamente a issue4, o
[checkpoint de ativação](activation-checkpoint.md) registra o aceite conjunto das
#48/#49/#50/#51 e o ensaio nativo encerrado em12/11. Essa entrega não autoriza
nova execução nem replay; não iniciar outra feature a partir desse checkpoint.

Antes de commit, revisar somente os arquivos do escopo, testes pertinentes,
staged/segredos e checks do AGENTS. Commits e pull request seguem
[CONTRIBUTING.md](../../CONTRIBUTING.md#commits); nunca push direto em `main`.

No pull request (ou na issue, para entregas sem pull request), registrar resultado,
comandos e contagens efetivos, arquivos, limitações e bloqueios. Diferenciar
implementado, testado por fixture, validado em ensaio real e implantado. Sem
aprovação/ambiente, não declarar concluída a parte dependente. Encerrar a sessão
sem iniciar outra entrega.

Entrega #5: [campanha verificada e encerrada](../../labs/linux/CAMPAIGN-VERIFIED-2026-11-12.md).
#52/#53/#54 atendidas; original b7, catálogo versionado inicializado sob aprovação
adicional, uma campanha real43bytes COMPLETED/INCONCLUSIVE/CLEANED. Lab revogado,
contas próprias inativas/zero sessões próprias e recursos encerrados. Histórico,
backup, diário/fences e pacotes consumidos preservados. Não iniciar outro ensaio
ou outra entrega a partir desse checkpoint. Conferir CI final e comentários.

Entrega #6: [checkpoint PKI Wazuh](wazuh-pki-checkpoint.md). #55/#56 e dependência
#149 entregues; [ensaio real #57 verificado e encerrado](../evidence/wazuh-tls-2026-11-12/VERIFIED.md)
após autorização específica e reconciliação sem replay. Laboratório parado,
volumes/configuração antiga preservados; ambas as autorizações consumidas.
Sem novo marcador ou operação normal. Conferir CI final e comentários das issues;
não iniciar outra entrega.

Entrega #7: [checkpoint da revisão integrada](wazuh-cycle-checkpoint.md),
#58/#59/#60 concluídas em16/11. Campanha única atual COMPLETED/DETECTED/CLEANED,
43bytes/regra100200/zero técnicas ATT&CK; UI/JSON/HTML/PDF da mesma run verificados.
Lab revogado, contas próprias inativas e recursos encerrados. Pacotes/autorizações
consumidos; não repetir efeito ou inferir operação contínua.

Entrega #10: [checkpoint da validação integral](ci-validation-checkpoint.md).
#67/#68/#69 concluídas em sequência: diagnóstico do incidente GitHub, CI integral
da fonte fixada com3377Python/9skips e91React, evidências e implantação distintas.
Commits finais somente documentais; Demo anterior preservado. Não iniciar outra
entrega ou laboratório a partir desse checkpoint.

Entrega #11: [checkpoint de recuperação b7](backup-b7-checkpoint.md).
#70/#71 concluídas em sequência: cópia a0 e backup fresco b7 restaurados com
imagens compatíveis; reconciliação real e fixture não vazia de relatórios
validadas separadamente. Demo preservado/ready, clones removidos, sem cutover
ou retomada de campanhas. Conferir CI final nos comentários da #11 e parar.

Entrega #12: [base demonstrável consolidada](release-checkpoint.md).
#72 revisou controles/dependências;#73 demonstrou instalação nova e dois percursos
Demo;#74 consolidou matriz/docs sem reescrever evidência histórica. CI da fonte,
imagem temporária testada e Demo anterior ativo são distintos. Visibilidade
GitHub PUBLIC diverge da política privada; sem alteração de visibilidade nesta
entrega. Ver provas/limites, comentários finais e sincronização. Parar após esse
aceite; próxima issue é escolha explícita do usuário.

Entrega #8: [checkpoint dos perfis Wazuh](wazuh-schema-checkpoint.md).
#61/#62 implementadas e verificadas por contrato local. Após autorização
explícita de retomada, #63 consultou o Indexer real em
17/11, perfil `wazuh-4.14.9/1`, alerta original preservado e archives404; CLEANED.
#61/#62/#63 atendidas, sem nova campanha ou implantação permanente. Conferir
provas/limites/CI no checkpoint; pacotes consumidos. Parar após esse aceite.

Entrega #13: [checkpoint do catálogo Atomic offline](atomic-catalog-checkpoint.md).
#75/#76/#77 concluídas e pendências corrigidas na retomada: CI integral44151198083
SUCCESS na fonte0517d24,3525Python/9skips opcionais,98React e21testes de segurança.
Lint/build/auditorias e Firefox real aprovados; nenhum Atomic executado. Fork local
picomatch revisado/licenciado e inventário Wazuh b7 fixado, sem gates relaxados.
Demo/Labs originais preservados; sem implantação. Provas/falhas históricas no
checkpoint. Parar após esse aceite, sem avançar para outra entrega ou laboratório.

Entrega #14: [checkpoint da execução Atomic](atomic-execution-checkpoint.md).
#78 fixou um GUID; #79 entregou o adaptador fechado. #80 teve um único ensaio
nativo autorizado em18/11: [COMPLETED/INCONCLUSIVE/CLEANED](../evidence/atomic-execution-2026-11-18/VERIFIED-80.md),
synthetic=false,43bytes/0400→0600. Lab revogado, contas próprias inativas/zero
sessões e recursos próprios encerrados; três volumes retidos sem consumidores.
Pacote202afac5/autorizações consumidos, sem replay ou operação contínua.
CI da fonte44205114457 SUCCESS,3615Python/9skips e98React. Originais preservados,
metadados importados não executáveis. [Aceite conjunto da #14](../evidence/atomic-execution-2026-11-18/ACCEPTANCE-14.md)
realizado em18/11, critérios do pai atendidos. Entrega encerrada; parar.

Entrega #15: [checkpoint dos comportamentos Linux](linux-behaviors-checkpoint.md).
#81/#82/#83 concluídas: processo benigno sem técnica e shell Unix fixo com
T1059.004 limitada, cada qual com uma run nativa autorizada em18/11,
COMPLETED/INCONCLUSIVE/CLEANED, synthetic=false. Labs revogados, quatro contas UI
inativas/zero sessões, recursos encerrados e seis volumes retidos sem consumidores.
CI da fonte1dcff25 SUCCESS,3733Python/9skips e98React. [Aceite conjunto](../evidence/linux83-2026-11-18/ACCEPTANCE-15.md)
conferiu critérios, hashes, encerramento, imagens retidas e sincronização sem
repetir efeito/abrir volumes. Autorizações/pacotes consumidos, sem operação
contínua. Entrega encerrada; parar e não iniciar outra feature.

Entrega #16: [checkpoint da conversão Sigma](sigma-conversion-checkpoint.md).
#84/#85/#86 atendidas em18/11 após pedido explícito de resolver o bloqueio:
conjunto oficial compatível em venv/processo separados, sem reduzir o parser2.0.1
da API. Perfil/pipeline/API limitados e UI por versão/hash com download validado.
139Python pertinentes/115React; Firefox real com query/download e relatórios
preservados; imagem dedicada testada sem rede/volumes. CI69ae1e4 SUCCESS,
3781Python/9skips existentes e115React, quatro partições e React conferidos.
[Provas/aceite conjunto](../evidence/sigma-conversion-2026-11-18/README.md).
Demo ativo b8 preservado; sem implantação, SIEM ou Lab. Entrega encerrada; parar.

Entrega #17: [checkpoint da validação Sigma](sigma-validation-checkpoint.md).
#87/#88/#89 e [aceite conjunto](../evidence/sigma-validation-2026-11-18/ACCEPTANCE-17.md)
atendidos em23/11. Ensaio novo autorizado SIGMA_NATIVE_QUERY_VERIFIED/CLEANED:
quatro campos físicos, positiva1/negativa0 sobre alerta original da #59 idêntico,
duas limpezas de cursor e role original restaurada após grant mínimo temporário.
Zero recursos próprios/nove volumes sem consumidores; PKI nova separada e originais
preservados.207testes locais/lint e CI13ff3d8 SUCCESS,3857Python/9skips e115React.
Sem novo marcador/run/veredicto ou implantação no Demo. Autorizações/pacotes
consumidos, tentativas anteriores retidas; **parar sem iniciar outra entrega**.

Entrega #19: [checkpoint da revisão administrativa ATT&CK](attack-admin-checkpoint.md).
#92/#93/#94 e aceite conjunto atendidos em23/11: cache privado opt-in, revisão
web por hash e publicação host-only, demonstrados com candidato oficial20.0
preexistente em schema descartável. JSON/HTML/PDF históricos idênticos; nenhuma
versão nova inventada. CI57f2bba SUCCESS na segunda tentativa,3877Python/9skips
e125React; falha SQLite da primeira tentativa preservada nas provas. Demo
anterior/Labs preservados, sem implantação. Entrega encerrada; parar.

Entrega #20: [checkpoint de relações ATT&CK](attack-context-checkpoint.md).
#95/#96 e aceite conjunto atendidos em23/11: contexto oficial versionado `/2`,
enriquecimento offline e modal com pai/subtécnicas e eventos registrados separados
das referências. Legado/ausência explícitos, sem herança de cobertura. Migração
explícitae2a71c9d064b testada somente em schemas descartáveis; histórico/relatórios
preservados. CI975a155 SUCCESS,3897Python/9skips e136React/21glob; Firefox1440px/390px
verificado e recursos próprios encerrados. Demo b8 anterior preservado, sem
implantação ou operação Linux/Wazuh. Provas/falhas anteriores e sincronização nos
comentários/checkpoint. Parar neste escopo; não iniciar outra entrega.
