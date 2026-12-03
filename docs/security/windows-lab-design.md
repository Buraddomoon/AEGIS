# Lab Windows — especificação offline da #128

Em 10/11/2026, a baseline `a644838` tinha runner Linux. Na fonte revisada
`2152c882ddea09734a4c274e26de72208752205d`, o [registro da #25](../operations/lab-registry.md)
segue específico para Linux. A API recusa escopo Linux para ativo Windows e o
teste PowerShell do Demo é sintético. Este documento especifica o primeiro
perfil Windows da [#32](https://github.com/Buraddomoon/AEGIS/issues/32).
[Seleção de ativo](../../apps/api/aegis/services.py#L100)
· [Catálogo Demo](../../apps/api/aegis/seed.py#L26)

## VM, propriedade e custo

- Perfil proposto com uma VM dedicada Windows Server 2025 Standard Server Core
  x64 em grupo de trabalho, NTFS local, 2 vCPU, 4 GiB de RAM e 64 GiB de disco.
  O dimensionamento inicial precisa ser confirmado na imagem escolhida. Registrar
  origem, edição, build, atualização cumulativa e hash da imagem antes do preflight.
  [Hardware Windows Server](https://learn.microsoft.com/en-us/windows-server/get-started/hardware-requirements)
  · [Opções de instalação](https://learn.microsoft.com/en-us/windows-server/get-started/install-options-server-core-desktop-experience)
- O proprietário deve aprovar hipervisor/provedor, licença e ativação aplicáveis,
  limite monetário e duração da VM e da CI Windows. A cotação deve incluir
  licença/acesso, computação, disco, retenção, tráfego, minutos de CI e teardown.
  Essas decisões estão pendentes.
  [Licenciamento Windows Server](https://www.microsoft.com/en-us/licensing/product-licensing/windows-server)
- Usar rede privada exclusiva com firewall negando por padrão e permitindo
  somente os pares, endereços e portas revisados para controle e coleta. Sem
  bridge para a LAN, entrada pública, saída de internet durante o ensaio,
  domínio corporativo, compartilhamento de host, RDP, SMB ou WinRM. O preflight
  requer prova de isolamento no hipervisor e no convidado. A autorização deve
  fixar VM, ativo, lab, responsáveis, janela UTC, dados permitidos e destino das
  evidências. Excluir `qasrc`, Linux/Wazuh e volumes, diários e PKI existentes.

## Identidade e autorização

Reutilizar os [contratos de domínio](../../apps/api/aegis/domain/contracts.py)
`ExecutionAdapter`, `ExecutionContext`, `Event` e `Collection`, o fluxo de
aprovação/worker e a semântica de spec, geração e recibo do
[protocolo Linux](../../apps/api/aegis/lab_runner/protocol.py). O perfil Windows
tem versão, allowlist e identidade próprias. Começa desabilitado e exige binding
host-only do endpoint, workspace, lab, ativo e runner exatos.

O worker usa HTTPS/mTLS com cadeias dedicadas e distintas para cliente e
servidor. Verificar SAN do destino, EKU, validade e fingerprints dos pares.
Sem redirects, proxies de ambiente ou fallback de alvo. Proteger as chaves por
ACL e separar as identidades de execução e de coleta. O preflight somente
leitura confere plataforma/build, perfil, binário, política local e identidade.
A revisão do inventário confirma os valores relatados pela VM. O hash vincula
o conteúdo revisado ao escopo. O mTLS autentica o par.

A execução exige lab, janela e preflight vigentes e aprovação de um
administrador ativo distinto do solicitante. O worker revalida sob lock
antes do dispatch. O runner exige a identidade do worker designado e o escopo
do pacote local de uso único, com prazo, identidade do lab/ativo e hash do escopo
fixados. Drift de identidade, build, artefato, regra ou política impede novos
starts. A recuperação usa somente o vínculo original, inclusive após a revogação
do direito de executar. [Dispatch existente](../../apps/api/aegis/worker.py#L212)

## Protocolo e efeito único

| Operação | Contrato proposto |
| --- | --- |
| Identidade e consulta | Somente leitura. Consultar pelo UUID canônico do job e conferir spec, geração e estado devolvidos. |
| Preparar | JSON versionado com runner/lab/ativo, UUID do job, perfil único `windows-file-marker/v1`, marcador, hash do escopo e deadline UTC. Rejeitar campos desconhecidos, chaves duplicadas e corpos acima de 32 KiB. O PostgreSQL grava dispatch antes da RPC de preparo. O runner grava spec, geração e reserva com concorrência 1, sem processo ou arquivo de teste. |
| Iniciar | UUID do job, hash canônico da spec e geração original. O diário do runner consome o direito de start antes de criar o processo. Pedidos repetidos, concorrentes, expirados ou de outra geração jamais repetem o efeito. |
| Cancelar e limpar | UUID, hash e geração originais. Cancelar aciona o término e limpar é idempotente. Erro, timeout ou HTTP 404 exigem reconciliação. |

O programa Windows x64 revisado usa `C:\Program Files\AEGIS\aegis-marker.exe`.
Seu único argumento variável é `aegis-<UUID canônico minúsculo>`, gerado pelo
serviço, associado ao job e validado em ambas as pontas. A criação é exclusiva em
`C:\ProgramData\AEGIS\markers\<marcador>.txt`, com os 42 bytes ASCII do marcador
seguidos de LF, total de 43 bytes. A conta executora tem acesso restrito ao
workspace e carece de permissão de escrita no binário e em seus ancestrais.
Validar volume e identidade pelo handle e recusar reparse points, links e
redirecionamento no arquivo ou nos ancestrais. Sem sobrescrita, caminhos
livres, intérprete, scripts, rede pelo programa, processos descendentes,
persistência do efeito, evasão ou coleta de credenciais. O comportamento
`windows-file-marker` fica sem associação ATT&CK.

O watchdog local usa um Job Object com um processo ativo, sem breakaway e com
`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`. Criar o processo já dentro do job via
`PROC_THREAD_ATTRIBUTE_JOB_LIST`, com handle do job não herdável. Falha nessa
configuração impede lançamento. Um lease monotônico não renovável de até 5 s,
limitado pelo deadline aprovado, aciona término no vencimento. Cancelamento
também aciona término. O watchdog solicita término sem esperar locks do diário
e confirma saída antes de gravar o resultado ou limpar. Isso requer teste na
build Windows escolhida.
[Criação do processo](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute)
· [Limites do Job Object](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_basic_limit_information)

## Recuperação e evidências

- O recibo `synthetic=false` vincula job, geração, spec/escopo, perfil,
  identidade, horário, saída, tamanho e hash do arquivo. `SUCCEEDED` requer
  saída bem-sucedida e recibo verificável. Reconciliar dispatch sem resposta por
  consulta ao runner e ao diário originais. Reinício jamais retoma o efeito.
  VM clonada ou restaurada de snapshot anterior fica em quarentena. A decisão
  de continuidade precisa da revisão do hipervisor e do dispatch preservado no
  PostgreSQL, fora do snapshot da VM.
- Após saída confirmada, o cleanup remove somente o marcador atribuído ao job
  e verifica ausência no workspace original. Preservar diário, fence, recibos
  e eventos. Identidade ambígua, objeto inesperado, processo não confirmado ou
  I/O inconclusiva deixam `CLEANUP_FAILED` e reserva em quarentena. O administrador
  recupera com o vínculo e o diário originais. Até comprovar o encerramento,
  mantém a VM isolada e a reserva bloqueada.
- O coletor separado, com identidade autenticada e permissão somente leitura,
  acessa o canal `Security` do Windows, provedor `Microsoft-Windows-Security-Auditing`,
  evento `4663` de sucesso. Preflight verifica auditoria de sistema de arquivos e
  SACL de escrita restrita ao SID executor e à pasta de marcadores. Para emitir
  telemetria, conferir VM/ativo de origem, SID, executável, caminho exato com
  marcador, `WriteData` no arquivo e janela UTC. Preservar ID do registro e
  validar o mapeamento antes de preencher `Event`. Reter somente os registros
  próprios e campos autorizados, com limite e diagnóstico de lacunas.
  [Auditoria de arquivos](https://learn.microsoft.com/en-us/windows-server/identity/ad-ds/plan/security-best-practices/advanced-audit-policy-configuration)
  · [Evento 4663](https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-10/security/threat-protection/auditing/event-4663)
- O recibo confirma execução e o 4663 fornece telemetria. `DETECTED` exige
  alerta defensivo independente que corresponda à regra revisada e à correlação
  do domínio. Sem fonte/regra de alerta, o resultado é `INCONCLUSIVE` com a
  observação correlacionada, quando disponível. Fonte indisponível ou janela
  incompleta exige registrar a limitação. UI e exportações identificam plataforma,
  origem e limites. [Validação de domínio](../../apps/api/aegis/domain/validation.py)

## Modelagem de ameaças

Os cenários descrevem riscos do desenho. O operador controla pedidos na API,
um vizinho de rede controla seu tráfego e a conta executora tem escrita no
workspace. O provisionamento da imagem e o administrador do hipervisor estão
na base de confiança. A propriedade da VM exige verificação independente do mTLS.

| Fronteira e risco | Controle e prova esperada |
| --- | --- |
| Operador/API → worker. Alteração de escopo ou autoaprovação poderia causar efeito em outro ativo. | Aprovação segregada, binding e hash exatos sob lock. Recusar escopo, ativo, workspace ou prazo divergentes antes de enviar a RPC. |
| Worker → VM. Vizinho de rede tenta se passar por um par ou reaproveitar pedido. | Rede dedicada, mTLS com pares fixados e consumo durável. Recusar certificado ou geração incorreta e demonstrar efeito único sob concorrência, resposta perdida e reinício. |
| Runner → processo/NTFS. Conta local ou falha de I/O pode desviar escrita/remoção ou deixar processo ativo. | ACLs, operações restritas ao objeto, limite de processo e watchdog. Testar reparse/link, arquivo inesperado, disco indisponível, morte do supervisor e ausência de resíduos. Reter reserva sob ambiguidade. |
| Windows → coletor → validador. Evento alheio ou lacuna pode gerar conclusão indevida. | Identidade de origem e separação entre contas e canais. Conferir evento nativo e janela, rejeitar marcador/ativo/regra divergentes e evidenciar indisponibilidade. |

## Validação e pendências

- [#128](https://github.com/Buraddomoon/AEGIS/issues/128) entrega a especificação
  e a revisão offline, sem criação de VM.
- [#129](https://github.com/Buraddomoon/AEGIS/issues/129) depende da decisão de
  ambiente e da revisão de uso/custos para validação dedicada. Fixtures cobrem
  schema, autorização, transições, replay e correlação. O job Windows aprovado
  deve validar Job Object, término sob falha e semântica NTFS na build escolhida,
  inclusive ausência de filhos órfãos e cleanup após crash.
- [#130](https://github.com/Buraddomoon/AEGIS/issues/130) depende do adaptador
  verificado e de autorização específica para VM, janela, efeito e coleta. Em
  uma única run, verificar recibo e evento nativo, negativa de correlação sobre
  os mesmos registros, plataforma/limites na UI e encerramento dos recursos
  próprios. Preservar evidências e diário autorizados antes do teardown. Sem
  pacote e ambiente aprovados, a campanha e o aceite do pai seguem pendentes.
