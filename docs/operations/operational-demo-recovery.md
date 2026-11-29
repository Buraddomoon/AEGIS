# Recuperação operacional do Demo — #29

Escopo: [#119](https://github.com/Buraddomoon/AEGIS/issues/119) →
[#120](https://github.com/Buraddomoon/AEGIS/issues/120) →
[#121](https://github.com/Buraddomoon/AEGIS/issues/121). Este documento define o
conjunto e os gates. O perfil próprio entre duas VMs foi verificado e encerrado
em29/11/2026: [provas](../evidence/operational-recovery-2026-11-28/README.md) e
[aceite conjunto](../evidence/operational-recovery-2026-11-28/ACCEPTANCE-29.md).
Estado resumido no [checkpoint](../development/operational-recovery-checkpoint.md).
O ensaio não implanta serviço permanente nem recupera o backup humano.

As dependências #11 e #28 estão concluídas. A #11 comprovou restore/boot em
quarentena e reconciliação de cópias compatíveis; a #28 aceitou custódia externa
manual e restore nativo local dos ZIPs entregues. Nenhuma demonstrou recuperação
em outro computador ou concedeu autorização para novo transporte/cutover.
Os pacotes e ensaios anteriores continuam encerrados.

## Conjunto recuperável e origem confiável

Um dump sozinho não é backup completo. O inventário privado de uma recuperação
deve vincular cada item abaixo à mesma origem e ao snapshot escolhido. Guardar
referências de integridade por canal confiável separado; hash não é assinatura.
Não publicar nomes de contas, caminhos privados, dumps, manifests operacionais,
configuração, chaves ou hashes de backups humanos em Git/issues.

| Item | Fonte existente | Exigência antes do boot |
| --- | --- | --- |
| Dados | `scripts/demo_backup.py`, envelope age e manifesto de inventário | Origem confiável, chave correspondente, autenticação da cifra e comparação de dados/estrutura após restore; sem fallback para o banco fonte |
| Aplicação e frontend | Imagem compatível retida, commit e locks correspondentes | ID imutável, arquitetura/OS, revisão Alembic esperada e frontend da mesma imagem; rebuild é outra imagem |
| PostgreSQL | ID de imagem registrado no manifesto | PostgreSQL17 e a imagem exata disponível no destino; a CLI recusa pull e substituição silenciosa |
| Redis | Imagem local identificada para o ciclo | Instância nova, senha nova, sem RDB/AOF antigo; filas duráveis são reconciliadas no PostgreSQL |
| Código de operação | Checkout confiável, scripts, `alembic.ini`, fixtures e locks | Compatibilidade com a imagem/schema escolhido; nenhum arquivo de configuração humana incluído no checkout transportável |
| Configuração | Lista privada de nomes e finalidade das variáveis, origem/orientação TLS e redes revisadas | Recriar somente valores aprovados para o destino; não copiar `.env` integral nem habilitar conectores por herança |
| Roles/ACL/HBA | `runtime_grants.py`, `recovery.py`, provisionamento do clone | Recriar papéis mínimos no destino vazio e verificar privilégios efetivos; o dump é restaurado sem owners/ACLs |
| Segredos | Custódia privada independente da chave age e referências de acesso | Preservar chaves antigas para seus backups; gerar credenciais SQL/Redis/conta/token novas no destino, sem argv/log/camada de imagem |
| Artefatos externos | Inventário explícito de presença/ausência | Dump não inclui PKI, journals/intents/fences de runner ou evidência externa; não recuperar operações reais a partir desse conjunto Demo |
| Evidência | Recibos, intenções, hashes e tempos privados; resumo sanitizado | Vincular conjunto, IDs de imagem, destino e cleanup; recibo só após a fase correspondente e encerramento confirmados |

O backup aceito pela #28 é b7/33 tabelas, snapshot de 27/11/2026 20:28 UTC,
3.399 linhas. Esses números são evidência histórica, não inspeção do banco ativo
nesta sessão. O checkout examinado em 28/11 tem head Alembic
`f3b28c5d901a` e 36 tabelas pelo metadata incluindo Alembic. Código atual não
substitui automaticamente a imagem b7. `required_revision()`, o review e a
reconciliação exigem correspondência exata; não migrar o backup nem remover a
guarda para fazê-lo passar. Escolher a combinação compatível e registrar a
decisão antes do ensaio. Ver [compatibilidade anterior](backup-recovery.md).

### Preservação e exportação de imagens

1. Em host autorizado, identificar por ID a imagem efetiva da aplicação e as
   imagens PostgreSQL/Redis necessárias. Registrar OS/arquitetura, revisão,
   commit/locks e limitações conhecidas no inventário privado.
2. Antes de qualquer build/retag, criar referência local dedicada, inédita por
   imagem, e conferir que resolve para o mesmo ID. Preservar todas as referências
   históricas. Somente anotar o ID não retém a imagem.
3. Sob plano de transporte aprovado, usar `docker image save` para as referências
   preservadas em arquivo privado novo; `docker export` de container não substitui
   esse arquivo de imagem. Calcular integridade do arquivo e protegê-lo conforme
   sua sensibilidade; manter metadados de custódia separados. Tags locais não
   protegem contra perda do host.
4. Conferir integridade antes de `docker image load` em destino vazio autorizado;
   conferir IDs/OS/arquitetura após o load, sem sobrescrever tags preexistentes.
   Se houver conflito ou ID ausente, parar. Não usar pull/rebuild como prova de
   identidade com a imagem preservada.

O ensaio próprio46226448119 inspecionou, exportou por ID, transportou cifradas
e importou as três imagens em outro host, sem pull/rebuild no destino. IDs e
integridade constam nas provas. Imagens e backups humanos não foram acessados;
seu uso futuro exige outro inventário compatível e autorização específica.

## Destino vazio e privilégios

O operador precisa delimitar host, recursos, diretórios privados e Docker local
Linux/POSIX, incluindo socket Unix e suporte a permissões/ownership e tmpfs.
O fluxo atual de `demo_backup.py` fixa `unix:///var/run/docker.sock`, ignora
contexts remotos e exige `getuid`, arquivos0600/diretórios0700. Windows nativo
não satisfaz esse contrato. Não emular essas guardas nem instalar stack para
contornar a ausência do ambiente sem escopo específico.

Provisionar somente recursos novos próprios. Banco `aegis_restore` do ensaio
fica sem rede externa, portas, mounts persistentes ou socket Docker montado;
API/Redis/worker compartilham o namespace desse banco. Não usar `make up` ou o
serviço `migrate` do Compose para recuperar o snapshot: eles executam migração,
seed, grants e inicialização normal. Nenhuma migração é implícita no restore.

| Identidade | Privilégios e duração |
| --- | --- |
| Administrador host-only do clone | Restore/provisionamento e reconciliação no banco novo; nunca credencial da API/worker; TCP administrativo rejeitado pelo HBA do ensaio |
| `aegis_recovery` | Login próprio, SELECT e transações read-only; sem memberships, ownership, CREATE/TEMP, escrita por tabela/coluna, execução de funções da aplicação ou large objects; restrições verificadas por `database_guard` |
| `aegis_app` novo | NOINHERIT/NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOREPLICATION/NOBYPASSRLS; grants revisados de `RUNTIME_PERMISSIONS`, revogações append-only e por coluna; sem acesso ao schema privado `aegis_recovery_guard` |
| Conta administrativa Demo nova | Criada somente após reconciliação, senha nova e escopo sintético novo; não reativar usuário/sessão antiga |

A política de quarentena aplica também revogação de funções large object de
PUBLIC **somente no clone descartável**. Não alterar grants globais/roles da
fonte ou de outros projetos. Validar privilégios efetivos em READ WRITE além de
conferir configuração read-only. Não importar roles globais do host anterior.

Na configuração nova, revisar `DATABASE_URL`, `REDIS_URL`, `PUBLIC_ORIGIN` e
`SECURE_COOKIES`. Em quarentena usar `OPERATING_MODE=recovery`, token independente
e binding atual de `RECOVERY_RECONCILIATION_ID/HASH` quando aplicável. O token
recovery não é sessão normal. Conectores Wazuh, registros/configuração Linux,
perfis defensivos e scheduling Linux continuam ausentes/desligados; nunca
transportar automaticamente certificados ou configurações desses laboratórios.
TLS/proxy/publicação além do loopback exigem revisão específica do destino.

## Gates da transição #120

Reutilizar `recovery.py`, `reconciliation.py`, `recovered_demo.py`,
`scripts/demo_backup.py` e `scripts/recovery_cycle_runtime.py`. O código atual
ensaia um ciclo **descartável** e remove o clone. O perfil entre duas VMs abaixo
acrescenta origem parada, transporte e cutover interno limitado ao ensaio, já
verificados. Uma promoção persistente ou mudança do endpoint humano exige
procedimento/validação e autorização próprios; sucesso do ciclo não abre esse gate.

1. **Restore fiel:** verificar cifra, origem, imagem/schema e inventários antes
   de boot. SQL é executável: arquivo confiável é requisito. Divergência bloqueia.
2. **Quarentena:** API restrita e papel leitor novo, sem worker/scheduler/login
   normal; validar recusas dos entrypoints e de escrita. Rotas normais ficam503.
3. **Plano de reconciliação:** vincular hash do snapshot atual e ID novo. Estado
   real pendente, reserva ambígua, dispatch externo associado a pendência ou estado desconhecido
   bloqueiam a transação. Recibo antigo não satisfaz binding atual.
4. **Aplicação host-only no clone:** lock exclusivo/NOWAIT, hash revalidado,
   sessões removidas, usuários desativados, labs revogados, reservas liberadas
   apenas quando não ambíguas, schedules/grants revogados, pendências Demo
   canceladas pelas transições permitidas e relatórios PENDING marcados FAILED.
   Aprovações/scopes/resultados/históricos finais não são reescritos. Falha
   reverte a transação; não fazer reparo manual para obter recibo.
5. **Identidades novas:** somente com blockers/fences zerados e recibo atual,
   provisionar role/senhas/Redis/conta/lab/ativo sintéticos novos. Nenhum worker
   antes desse gate. Aprovação nova com scope novo; não readquirir efeito ambíguo.
6. **Ciclo limitado:** API e worker normais apenas no destino isolado; uma run dos
   quatro testes Demo, evidências e relatórios sintéticos, hashes e linhas
   históricas conferidos. Isso não prova detecção real ou retomada Lab.
7. **Encerramento:** revogar lab novo, consumir aprovação própria, fechar sessão,
   desativar conta e exigir zero pendências. Encerrar worker→API→Redis→DB;
   falha de ownership/cleanup retém dependências e bloqueia recibo. Preservar
   intents/diagnóstico, sem prune/replay ou remoção de recursos de terceiros.

Testes existentes cobrem guardas, DB/API/worker, falhas por fase e rollback.
Executar no ambiente compatível, com PG/Redis de testes em sequência, conforme
[guia de testes](../development/testing.md). Passes de contratos sem I/O e
inspeção estática não substituem boot com roles mínimos, restore real ou ensaio
entre hosts. Falhas ambientais são evidência de bloqueio, não sucesso parcial
do ensaio operacional.

## Pacote concreto exigido antes da #121

Preencher em registro privado e publicar somente resumo sanitizado para decisão:

- Conjunto/snapshot e referência confiável; imagens exatas, arquitetura, schema,
  roles/ACL, caminho de recuperação da chave e itens ausentes do inventário.
- Destino novo escolhido, ownership, capacidade, isolamento, armazenamento e
  janela; origem a preservar, recursos permitidos e proibição de alvos Lab.
- Transporte delimitado dos artefatos e custódia separada de chaves; nada enviado
  apenas porque as dependências estão fechadas.
- Ações exatas: ensaio isolado, ou também transição persistente e cutover;
  endpoint/origem/TLS, novas identidades e quem aprova cada fase.
- Interrupção/fence de escrita da origem, instante de referência e condição
  comprovável de ausência de dois workers ativos sobre a mesma operação.
- Rollback: gatilhos, preservação da origem/backup e responsáveis. Falha no novo
  destino não autoriza reativar automaticamente contas/jobs da origem; se houver
  escrita nova, reconciliar a divergência antes de qualquer retorno autorizado.
- Orçamento e condição de cleanup, recursos a reter, prova de ausência de filhos
  e limites aceitos; não apagar arquivos humanos ou imagens anteriores.

Sem conjunto compatível validado, destino e aprovação específica, parar antes
do transporte/start/cutover. Esses gates foram atendidos para a tentativa
46226448119; sua autorização está consumida e não libera nova execução.
Após autorização, medir separadamente snapshot, início da indisponibilidade,
início/fim do restore, gates, ciclo e eventual serviço aceito. RPO observado
depende do snapshot e do fence da origem; RTO observado inclui o intervalo de
indisponibilidade definido. Tempos locais de restore da #28 não medem RPO/RTO
de recuperação entre hosts e não são SLA.

## Implementação do ensaio próprio entre duas VMs

`scripts/operational_recovery_assay.py` e o workflow manual
`.github/workflows/operational-recovery.yml` implementam o perfil fechado
`two-host-synthetic-demo/1`. A capacidade é demonstrada com uma origem Demo
nova, sintética e nativa; os critérios das issues não exigem mover o backup
humano ou implantar serviço permanente. As observações anteriores de falta
desses recursos continuam históricas, sem transformar esse perfil em prova
de recuperação do Demo humano. O aceite depende das provas reais do ensaio.

O primeiro job cria imagens dedicadas, fixa IDs/OS/arquitetura/schema e publica
um plano com SHA256. **Nenhum container da aplicação/banco é iniciado antes
da aprovação posterior, literal, pelo responsável que iniciou o workflow na
issue121.** A validade do plano é45min, sem renovação; aprovação antiga, de outro
ator, genérica ou de outro pacote não passa. Não fazer rerun de tentativa
consumida: usar nova proposta, imagens identificadas e nova aprovação.

O controlador gera uma identidade age exclusiva deste ensaio, guardada fora
do Git/artefatos/logs. Depois do aceite do pacote, cadastra o secret temporário
`AEGIS_RECOVERY29_<workflow_run>` sem sobrescrever secret existente. Só o passo
de recuperação no segundo job recebe a identidade; a variável é removida do
ambiente do processo e nunca herdada pelo Docker. O controlador remove esse
secret após a tentativa, inclusive falha; preservar a chave local protege a
cópia cifrada até sua expiração. Não reutilizar essa identidade como chave dos
backups humanos. [API oficial de secrets](https://docs.github.com/en/rest/actions/secrets).

O secret pertence ao environment exclusivo `aegis-recovery29-<workflow_run>`
do job de destino, criado/preparado durante a espera e removido com o secret
após a tentativa. Não usar secret de repositório criado depois do dispatch:
o GitHub lê secrets de repositório quando enfileira o workflow; secrets de
environment são lidos quando o job começa. Essa diferença foi reproduzida na
primeira tentativa autorizada, que falhou antes de qualquer restore.
[Semântica oficial de carregamento](https://docs.github.com/en/actions/reference/security/secrets#when-github-actions-reads-secrets).

Fluxo aprovado, limitado a recursos novos na VM hospedada:

1. **Origem:** PostgreSQL17 tmpfs/sem rede externa ou portas; Alembic explícito
   apenas no banco vazio. Reutiliza a fixture sintética não vazia de relatórios:
   dois READY, um FAILED, um PENDING, fila, reserva, sessão e schedule/grant
   antigos. API normal/Redis próprios, role runtime e conta/senhas novas.
   Conferir SPA/login/coverage/logout. Nenhum worker de origem é iniciado.
2. **Fence:** parar/remover API/Redis próprios; tomar snapshot final quiescido,
   comparar inventário antes/depois do dump e remover o banco. Fonte sem
   consumidores/escritas após o fence. Guardar instantes UTC reais. O serviço
   interrompido é somente esse Demo de ensaio, não o Demo humano.
3. **Conjunto:** `docker image save` dos três IDs, sem tags a sobrescrever;
   manifesto/data dump, lista/hash dos arquivos, imagens e configuração de
   provisioning revisada. Cifrar tudo com age/X25519 para o recipient aprovado.
   Upload somente de `bundle.age` e envelope público vinculados à mesma run;
   artefato cifrado retido por um dia. Chave/senhas/SQL/logs não são artefatos.
4. **Outro host:** segundo job em VM nova, com identidade de boot diferente e
   origem já encerrada. Conferir hash de envelope recebido por output confiável
   do primeiro job, ciphertext, recipient, run/commit/plano e autenticação age
   completa antes de expor conteúdo. Extrair somente quatro arquivos regulares
   de nomes fixos; recusar links, duplicatas, PAX, caminhos e tamanhos indevidos.
5. **Imagens:** validar hashes/IDs no arquivo exportado antes do load e IDs/
   OS/arquitetura depois; não reconstruir nem fazer pull no destino. Papel SQL,
   configuração/HBA e senhas do destino são provisionados novamente pelo fluxo
   existente; não restaurar roles globais, Redis antigo ou `.env` da origem.
6. **Três restores, uma run:** primeiro boot real em quarentena; depois plano
   deliberadamente obsoleto, erro real PostgreSQL, rollback com inventário
   idêntico e cleanup; por último restore/reconciliação/boot em quarentena,
   identidades novas e API/worker normais no endpoint interno do destino.
   Exatamente uma run/quatro testes Demo novos; fila/schedules antigos não
   executados, histórico e relatórios congelados preservados.
7. **Encerramento:** revogar lab novo/fechar sessão/desativar conta, remover
   worker→API→Redis→DB próprios e verificar ausência. Falha de cleanup retém
   dependências e impede sucesso. Remover staging decriptado e secret temporário;
   publicar só resumo sanitizado. Sem operação contínua ou endpoint público.

O cutover deste perfil é a aceitação do fluxo normal no endpoint interno da
nova VM depois da indisponibilidade comprovada da origem de ensaio. Não altera
DNS/TLS/proxy ou endpoint humano. RTO observado vai do pedido de parada da API
origem até o fluxo normal verificado no destino, incluindo empacotamento/fila/
transporte; utiliza relógios UTC do provedor. RPO observado zero é restrito ao
snapshot final **após** fence com nenhuma escrita posterior e inventário fiel;
não é ensaio de perda inesperada nem garantia de RPO/RTO/SLA. O pacote enumera
esses limites antes da aprovação. Somente após execução, cleanup, prova e aceite
conjunto podem ser encerradas #119→#120→#121 e então #29.
