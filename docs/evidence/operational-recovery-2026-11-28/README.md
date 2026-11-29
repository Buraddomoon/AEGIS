# Recuperação operacional Demo — #29/#119/#120/#121

Estado final: [aceite conjunto](ACCEPTANCE-29.md), ensaio entre hosts verificado
em29/11/2026. A cronologia abaixo preserva bloqueios, erros e propostas antigas;
não reutilizar pacotes/autorizações. Nenhuma operação contínua permanece ativa.

Retomada solicitada pelo responsável após os testes da fonte287ed69. Objetivo
agora é concluir os critérios restantes, com ensaio nativo próprio entre hosts,
não encerrar as issues somente por CI verde. Estado abaixo é cronológico;
aceite depende das fases realmente executadas e do cleanup.

## Implementação do ensaio

`cf7b5b79dd167dec1f662bb8034aa935f8bb728a` —
`feat(recovery): add approved encrypted two-host Demo rehearsal (Refs #119, Refs #120, Refs #121, Refs #29)`.

- `operational_recovery.py`: contrato fechado de plano/budget/ator/prazo,
  origem/destino distintos, arquivo limitado e medição explícita.
- `operational_recovery_assay.py` e workflow manual: preparar imagens/plano,
  exigir aprovação posterior específica, origem sintética nativa, fence e
  conjunto cifrado de dump/configuração/imagens; outro host com três restores
  (quarentena, rollback real, transição/ciclo Demo novo) e cleanup.
- Reutilizados backup/inventário, roles/HBA, reconciliação, API e worker reais
  existentes. Fixture não vazia inclui fila/reserva/sessão/schedule/grant e
  relatórios READY/FAILED/PENDING. Sem backup humano, Lab ou alvo externo.
- Runbook/guia e `make test-recovery` atualizados. A leitura anterior que exigia
  operar especificamente o backup humano/implantar serviço permanente excedia
  os critérios escritos das issues. Esse limite foi corrigido sem reescrever
  testes/evidência antigos ou alegar recuperação do Demo humano.

Local, `.venv/Scripts/python.exe`/Python3.14.4, `PYTHONPATH=apps/api` somente no
processo: `pytest tests/test_operational_recovery.py tests/test_recovery_guards.py tests/test_recovery_probe.py -q --tb=short`
→49passed/1aviso existente/0,54s. Trinta contratos novos e19guardas/probe; sem
Docker/DB. Ruff check/formato global aprovados; programas de provisioning/probe
compilados sem executar. Antes do commit, staged/segredos/whitespace e release
check aprovados:874arquivos/244Markdown/809links, zero erros. Push direto e
HEAD/remoto conferidos; sem branch/PR.

[CI da primeira fonte46182942068](https://github.com/Buraddomoon/AEGIS/actions/runs/46182942068)
disparada pelo push, com quatro partições e React inalterados. Não declarar
sucesso integral antes de conferir os cinco jobs. Uma correção posterior exige
validar sua própria fonte, independentemente desse resultado.

## Preparação recusada, sem efeitos de origem/destino

[Tentativa46182972376](https://github.com/Buraddomoon/AEGIS/actions/runs/46182972376),
fontecf7b5b7, job141096489458: preparação terminou **FAILURE/ValueError** antes
da publicação da proposta; destino141096812417 SKIPPED pela dependência falha.
Artefato público15278218412 contém somente `prepare-failure.json`,
`FAILED_NOT_VERIFIED`. Nenhuma aprovação emitida, identidade enviada ao provedor,
origem Demo/clone criado ou pacote de dados transportado. Pull/build preparatórios
de imagens na VM descartável não são boot/restore nem operação de laboratório.

Causa reproduzida: `prepared_at` e `expires_at` usavam chamadas de relógio
diferentes, produzindo validade ligeiramente maior que45min; o contrato recusou
corretamente. Correção usa um único instante-base. Teste de regressão com relógio
que avança a cada chamada valida45min exatos e que a preparação só chama
pull/pull/build, sem create/start de runtime.

Após correção, mesmo comando local acima →**50passed/1aviso/0,51s**, agora31
contratos novos e19guardas/probe; Ruff check/formato pertinentes aprovados.
Código de segurança de prazo não relaxado. A próxima execução é run/proposta
nova, não replay/renovação de uma autorização consumida.

## Gate ainda exigido antes dos efeitos

A #121 pede: “Ensaio próprio após escolha do destino e aprovação específica.”
O perfil proposto escolhe duas VMs novas Ubuntu24.04 em jobs sequenciais do
mesmo workflow; fonte Demo própria e endpoint interno do destino, sem endpoint
humano. Aprovação deve identificar a proposta real com imagens/commit/hash,
fence/disposição da origem própria, transporte cifrado, secret temporário,
três restores/uma run/quatro testes sintéticos e cleanup.

A chave de ensaio foi gerada no controlador, em diretório Windows com ACL
restrita ao operador; não é chave de backup humano. Somente recipient público
é passado à preparação. Secret exclusivo da run só será criado após aceite,
sem sobrescrever outro secret, e removido após a tentativa. Não publicar chaves,
credencial Git, plaintext, dumps, logs ou caminhos privados em Git/issue/artefato.
RPO/RTO só podem ser registrados a partir dos instantes do ensaio realmente
executado; plano ou CI não são essas medições. Até essas provas, pai/filhos
permanecem abertos. [Procedimento](../../operations/operational-demo-recovery.md).

## Nova proposta concreta preparada, ainda sem efeitos

Correção publicada em `1503fc2eb2ee718554eab1b89df60a87b73dbc4e`,
`fix(recovery): bind proposal expiry to a single clock instant (Refs #119, Refs #121, Refs #29)`.
Checks staged/release antes do commit aprovados:875arquivos/245Markdown/
811links locais, zero erros. Push direto, main local/remoto conferidos.
[CI anterior46182942068](https://github.com/Buraddomoon/AEGIS/actions/runs/46182942068)
cancelada automaticamente pelo push da correção: React/Python0/Python1
aprovados; Python2/Python3 cancelados, sem alegar CI integral verde.

[Run46183684773](https://github.com/Buraddomoon/AEGIS/actions/runs/46183684773)
preparou a proposta em28/11/2026 **19:56:46,300207 UTC**, com validade
exatamente45min, até20:41:46,300207 UTC. A espera de aprovação termina20:21:46
para reservar20min aos efeitos e encerramento. Fonte1503fc2, Linux/amd64,
schemaf3b28c5d901a. Pacote:
`d7d1134fbd9d79fe74e05dfd0771d45ff2cfef5ca30eba4de54e09130740a28c`.

Imagens efetivamente inspecionadas, com todos os IDs completos no manifesto
público e [comentário de proposta da #121](https://github.com/Buraddomoon/AEGIS/issues/121#issuecomment-7244952392):
aplicação`d48398d8d0f1`, PostgreSQL`fa7e2700e906` e Redis`78195281e51d`.
O novo teste de relógio corresponde ao pacote aceito pelo validador real.
Job141098711315 está no gate de aprovação posterior, sem container de DB/API,
backup, exportação/cifra de dados ou transporte de conjunto iniciados. Nenhum
secret de identidade foi cadastrado no provedor. Proposta não é autorização.

[CI46183661714 da fonte corrigida](https://github.com/Buraddomoon/AEGIS/actions/runs/46183661714)
em acompanhamento. Antes de liberar efeitos, conferir quatro partições e React
e obter o aceite do responsável sobre esse pacote concreto. Depois registrar
secret temporário novo e comentário de autorização exato, sem expor identidade
ou token. Pais/filhos continuam abertos enquanto essas fases não têm prova.

## CI completa da fonte exata do pacote

[46183661714](https://github.com/Buraddomoon/AEGIS/actions/runs/46183661714)
**SUCCESS**, fonte1503fc2eb2ee718554eab1b89df60a87b73dbc4e, attempt1,
19:55:20–20:06:35 UTC em28/11. Quatro jobs Python e React conferidos, logs
lidos; seleção, concorrência, limites e skips não alterados.

| Job | Resultado | Job ID |
| --- | --- | --- |
| Python0 | 1.016passed/2skips/1aviso,202,95s | 141098711867 |
| Python1 | 1.096passed/2skips/1aviso,271,00s | 141098711908 |
| Python2 | 1.112passed/1skip/1aviso,269,07s | 141098711930 |
| Python3 | 1.111passed/4skips/1aviso,276,81s | 141098711778 |
| React | 186passed/24arquivos +21glob; lint/formato/build/audit | 141098711645 |

Total **4.335Python passed/9skips opcionais existentes**,4.344casos;
31contratos novos incluídos na partição2, além das suítes de recuperação,
permissões, API/worker, rollback e histórico já existentes. Não somar rodadas
ou deselected complementares. Skips mantidos de inspeções opt-in por ausência
de imagem/API/DB/rede/objetos Demo ou ferramentas PostgreSQL locais opcionais.
Aviso upstream Starlette/httpx. Ruff/formato/mypy aprovados; auditoria Python
mantém um finding diskcache5.6.3/PYSEC-2026-2447 explicitamente revisado, não
zero findings; npm zero vulnerabilidades.

`bdd0f07d296b96e5c56bea52a1e005d640403f27` registrou a proposta sem alterar
código/testes/workflow da fonte validada. Na conclusão dessa CI, a run nativa
46183684773 permanecia no gate, sem identidade enviada ao provedor e sem
runtime de origem/destino. Aceite solicitado sobre o pacote concreto, porque
a #121 exige ensaio próprio após escolha do destino/aprovação específica.
Não converter esta CI em prova de transporte, restore entre hosts ou cutover.

## Retomada autorizada em29/11 e falha de carregamento do secret

O responsável respondeu “continue” em29/11 após a proposta delimitada de duas
VMs, transporte cifrado, secret temporário,3restores/1runDemo/4testes e cleanup.
A run46183684773 expirou no gate em28/11 20:22:08 UTC, destino SKIPPED, sem
efeitos. Não alterar/reutilizar aquele candidato. A continuidade foi registrada
[na #121](https://github.com/Buraddomoon/AEGIS/issues/121#issuecomment-7250751024)
como autorização corrente do mesmo procedimento/budget em tentativa nova,
sem ampliar para dados, serviço ou laboratório humanos.

[Run46225528346](https://github.com/Buraddomoon/AEGIS/actions/runs/46225528346),
fonte300f7b5 (somente documentação diferente da fonte1503fc2 validada), chave
de ensaio nova/ACL privada, pacote
`0058ef8a6ca85e25586883e9c13267632b482c73336942fe4914e647b6f939b7`.
[Aceite literal registrado](https://github.com/Buraddomoon/AEGIS/issues/121#issuecomment-7250771988)
após conferência do manifesto, antes dos efeitos; secret exclusivo cadastrado.

Origem job141229616010 **SUCCESS**: API/SPA/login/coverage/logout normais,
zero workers de origem, fixture não vazia **36tabelas/787linhas**, fence e
inventários antes/depois do dump iguais. Fonte própria removida, três imagens
salvas por ID, conjunto cifrado e upload concluído. Artefato público sanitizado
15296315248: `SYNTHETIC_SOURCE_FENCED_EXPORTED_CLEANED`; transporte cifrado
15296305360 (ZIP244.383.403bytes, retenção1dia). Imagens PostgreSQLfa7e2700e906
e Redis78195281e51d iguais às preparações anteriores; aplicação nova0783a2fe8feb,
sem afirmar identidade binária com rebuild anterior.

Destino job141230441522 **FAILURE/IdentityError** em29/11 04:40:41 UTC,
antes de decriptar/carregar imagens/criar clone ou executar restore/run.
Artefato15295977351 contém somente falha sanitizada. O secret de repositório
foi criado durante a espera, mas esse tipo é lido pelo GitHub ao enfileirar o
workflow; portanto não estava disponível no destino. Secret removido depois
da tentativa e ausência confirmada pela API; recibo de cleanup privado no
controlador, chave local preservada para o ciphertext próprio. Nenhum sucesso
de recuperação/cutover/RPO/RTO declarado e nenhuma issue fechada.

Correção: environment exclusivo do job destino, cujos secrets são lidos no
início desse job. Cadastro durante a espera, sem sobrescrever recurso/secret
existente; secret e environment próprios removidos após a tentativa.
[Fonte oficial](https://docs.github.com/en/actions/reference/security/secrets#when-github-actions-reads-secrets).
Adicionado teste de regressão do vínculo environment/job/secrets e marcos de
fase constantes sem dados sensíveis para diagnóstico. Local, mesmo conjunto
de contratos/guardas/probe: **51passed/1aviso/0,76s**, Ruff/formato aprovados.
Usar run nova e recursos/dados sintéticos novos, sem replay de estado antigo;
mantém3restores/1run de destino, nenhum dos quais começou nessa falha.

## Diagnóstico complementar do primeiro arquivo cifrado

Depois da falha46225528346, o controlador verificou somente seu próprio arquivo
sintético cifrado: autenticação age completa, quatro membros regulares fixos
(`bundle.json`, `manifest.json`, `database.dump`, `images.tar`), hashes dos arquivos
e três configurações de imagem iguais aos IDs do plano; `RepoTags` ausentes.
Nenhum SQL executado ou Docker iniciado no Windows. ZIP e plaintext temporários
próprios removidos por caminho exato, identidade preservada em custódia privada.
Esse diagnóstico separa a falha de disponibilização do secret da integridade
do conjunto; não é prova de restore nativo nem substitui a nova tentativa.

## Ensaio nativo aprovado entre hosts — verificado e encerrado

Correção executável `574ca814d18a1dbd12a6e6dabe456c8e6030fb43`,
`fix(recovery): load deferred identity from destination environment (Refs #119, Refs #120, Refs #121, Refs #29)`.
Local51passed/1aviso/0,76s e Ruff/formato aprovados. Revisão staged/segredos,
whitespace, check_staged e check_release aprovados antes do commit:
875arquivos/245Markdown/811links locais, zero erros; push/main sincronizados.

[Run46226448119](https://github.com/Buraddomoon/AEGIS/actions/runs/46226448119),
attempt1, workflow manual, fonte574ca81; 29/11 **04:49:11–04:55:20 UTC**,
**SUCCESS nos dois jobs**. Perfil `two-host-synthetic-demo/1`, duas VMs novas
Ubuntu24.04/Linux/amd64, schema `f3b28c5d901a`, nenhuma migração no restore.
[Aceite específico literal](https://github.com/Buraddomoon/AEGIS/issues/121#issuecomment-7250906772)
registrado depois da conferência do manifesto, conforme delegação atual do
responsável já registrada na #121; antes de criar a origem sintética.
Pacote novo, sem renovar o candidato expirado ou repetir efeitos anteriores:
`a74d20401248a6bf312879a177b6ef83f071c71921026bba6607639fe27da83c`.
Preparação04:50:25,055897 UTC/expiração05:35:25,055897 UTC.

| Evidência observada | Resultado |
| --- | --- |
| Origem job141232490099 | `SYNTHETIC_SOURCE_FENCED_EXPORTED_CLEANED`; SPA/login/coverage/logout normais; zero workers de origem |
| Snapshot | 36tabelas/787linhas; inventário antes/depois do dump idêntico após fence; origem própria removida antes do destino |
| Transporte | Dump, manifesto/configuração e três imagens preservadas por ID; conjunto age autenticado integralmente antes de extração/SQL; arquivo cifrado próprio, retenção1dia |
| Destino job141233470792 | `TWO_HOST_DEMO_RECOVERY_VERIFIED_CLEANED`, `synthetic=true`; três restores nativos com Docker/PostgreSQL/API reais |
| Quarentena | Boot com role leitor mínimo e API restrita, sem worker; guardas e revisão compatível verificadas |
| Rollback | Plano deliberadamente obsoleto provoca falha PostgreSQL real; inventário inteiro sem alteração, clone limpo e nenhum recibo de sucesso dessa fase |
| Novo ciclo | Reconciliação/fences antes do worker; senhas/role/Redis/conta/lab/ativo novos; exatamente1run/4testes sintéticos; fluxo normal do destino verificado |
| Históricos | `old_work_not_replayed=true`, `protected_history_unchanged=true`; pendências antigas não executadas e relatórios congelados preservados |
| Encerramento | `cleanup_confirmed=true`; recursos próprios removidos, conta desativada/lab revogado/sessão fechada pelo fluxo existente; staging decriptado removido |
| Custódia temporária | Secret exclusivo e environment próprios removidos pelo controlador; ausência conferida por GET404, recibo privado `absent=true` |

Identidades dos hosts (hash de boot), realmente distintas:

- Origem: `78f6158f32ebf9ac7f43aeaf3170bc0f8453dd4fa3aa6dfc67a46f01ad4276bd`.
- Destino: `6e949314e8a16284a469b4169386a8e7ad0f6cc34b7ebbac17880c044eaa8cf5`.

Imagens salvas na origem e verificadas/importadas no destino, sem pull/rebuild
de destino ou sobrescrita de tags históricas:

| Imagem | ID SHA256, Linux/amd64 |
| --- | --- |
| Aplicação/frontend | `f5d9f57302181612715951f9a34efb5460766f625e939a6954df0f3b76bc273d` |
| PostgreSQL17 | `fa7e2700e906190f900a3c9d47e87f9032cfa38b60d9ac25129a357f85c2da8c` |
| Redis8 | `78195281e51dbd6fe9bb58e1d804282afa7092b7f6eaa2312423729f56276c10` |

Marcos constantes do log de destino, UTC: envelope04:54:16,597;
identidade04:54:16,597; autenticação04:54:18,474; extração04:54:19,157;
identidade das imagens04:54:24,691; load04:54:25,128;
quarentena04:54:31,347; rollback04:54:48,513;
novo ciclo04:54:55,752; encerramento04:55:17,561.
Esses marcos são início das fases, não durações isoladas do restore.

Artefatos originais da mesma run, lidos via API; transcrição sanitizada acima
preservada no Git para além da retenção temporária, sem dump/log/chave/gerados:

- [Origem15295949131](https://github.com/Buraddomoon/AEGIS/actions/runs/46226448119/artifacts/15295949131),
  ZIP1.246bytes, contém proposta e `source.json`.
  SHA256 dos bytes originais de `source.json`:
  `87926ff8ec4f06001644130b34c41d9856c8e8ac8ab7059eb5560e01f1617256`.
- [Destino15296233193](https://github.com/Buraddomoon/AEGIS/actions/runs/46226448119/artifacts/15296233193),
  ZIP1.090bytes, `destination.json`. SHA256 dos bytes originais:
  `8a9ad10d71b993c54c36e7051a7dbc6860019248bc32ec3017867a6b3f40f487`.
- Conjunto cifrado15295899278, ZIP244.383.777bytes/1dia; proposta15295804244,
  ZIP891bytes. Nenhum conteúdo de linha, senha ou identidade age publicado.

**Medições observadas:** RPO **0s**, exclusivamente para o snapshot final depois
do fence de escrita da origem, sem escrita posterior e com inventário fiel.
RTO **179,956s**, desde o pedido de parada da API de origem até o fluxo normal
comprovado no destino, incluindo exportação/fila/transporte, usando relógios UTC
do provedor. `sla=false`. Não demonstram perda inesperada, benchmark/SLA,
endpoint público/TLS, alta disponibilidade ou serviço contínuo. O cutover foi
interno ao ensaio próprio; não houve mudança de DNS/endpoint ou backup humano.
Nenhum Lab/Linux/Wazuh/SIEM, marcador ou volume original operado. Pacote,
aprovação e orçamento consumidos; não fazer replay/reativação.

## CI integral da fonte executada e aceite final

[CI46226416375](https://github.com/Buraddomoon/AEGIS/actions/runs/46226416375)
**SUCCESS**, fonte574ca814d18a1dbd12a6e6dabe456c8e6030fb43, attempt1,
29/11 **04:48:45–05:01:21 UTC**. Os cinco jobs encerrados foram conferidos
pela API e os resumos lidos nos logs; seleção, quatro partições, max-parallel2,
timeout18min e skips preservados.

| Job | Resultado | Job ID |
| --- | --- | --- |
| Python0 | 1.016passed/2skips/1aviso,145,02s | 141232389284 |
| Python1 | 1.096passed/2skips/1aviso,268,52s | 141232389298 |
| Python2 | 1.113passed/1skip/1aviso,284,60s | 141232389345 |
| Python3 | 1.111passed/4skips/1aviso,391,45s | 141232389114 |
| React | 186passed/24arquivos +21glob; lint/formato/build/audit aprovados | 141232389321 |

Total **4.336Python passed/9skips opcionais existentes**,4.345casos;32contratos
de recuperação operacional na partição2. Não somar execuções/deselected entre
partições. Os skips são inspeções opt-in de imagens/API/DB/rede/objetos Wazuh
ausentes e ferramentas PostgreSQL locais opcionais, sem excluir o ensaio nativo
ou contornar falhas Windows. Aviso upstream Starlette/httpx permanece.
Ruff/formato/mypy aprovados; auditoria Python:1finding revisado,
diskcache5.6.3/PYSEC-2026-2447, caminho do parser não afetado, sem alegar zero
findings; npm audit zero vulnerabilidades. Source review46226416320 SUCCESS.

**Implementado:** contrato/plano e orquestração limitada com transferência
cifrada/configuração/imagens e uso dos mecanismos existentes de recuperação.
**Testado:** contratos e integrações da CI, mais ensaio nativo aprovado entre
hosts com dados sintéticos, rollback e cleanup. **Implantado:** somente recursos
temporários próprios do ensaio, agora removidos; nenhum serviço permanente.
O commit final acrescenta apenas documentação, mantendo executável/testes/
workflow idênticos à fonte574ca81 validada. Revisão staged/segredos/whitespace,
checks staged/release, hash/mensagem final e push sincronizado registrados nos
comentários finais de #119/#120/#121/#29, seguidos do fechamento nessa ordem.
[Aceite conjunto](ACCEPTANCE-29.md): critérios atendidos com limites explícitos,
sem pendência técnica para este perfil. Parar nesta entrega.
