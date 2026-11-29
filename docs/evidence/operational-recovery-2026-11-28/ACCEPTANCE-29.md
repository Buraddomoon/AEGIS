# Aceite conjunto — #29/#119/#120/#121

Em29/11/2026, os critérios técnicos foram conferidos no perfil aprovado
`two-host-synthetic-demo/1`, sem ampliar para recuperação do backup humano ou
implantação permanente. Dependências #11 e #28 fechadas; filhos nativos
#119→#120→#121, conforme ordem técnica das issues. O fechamento no GitHub segue
essa ordem, com comentários finais e sincronização antes do pai.

Fonte executável `574ca814d18a1dbd12a6e6dabe456c8e6030fb43`;
[ensaio46226448119](https://github.com/Buraddomoon/AEGIS/actions/runs/46226448119)
**SUCCESS**, dois jobs/hosts novos distintos. Aprovação específica do
[pacote a74d2040](https://github.com/Buraddomoon/AEGIS/issues/121#issuecomment-7250906772),
recebida antes dos efeitos. [Provas cronológicas, hashes e falhas](README.md).

[CI46226416375](https://github.com/Buraddomoon/AEGIS/actions/runs/46226416375)
**SUCCESS na mesma fonte**, quatro partições Python e React conferidos:
4.336Python passed/9skips existentes,186React/24arquivos e21glob. Ruff/formato/
mypy/build aprovados. Auditoria Python mantém1finding diskcache explicitamente
revisado; npm zero. Local51contratos/guardas/probe aprovados,1aviso upstream.
O commit final altera somente documentação; CI e ensaio fixam a fonte executável.

| Issue/critério | Implementação e evidência efetiva |
| --- | --- |
| #119: conjunto além do dump | Contrato `operational_recovery.py`, script/workflow e inventário do runbook vinculam commit/schema/OS/arquitetura/configuração/roles às imagens e snapshot; três imagens exportadas por ID e carregadas iguais no outro host, sem pull/rebuild de destino |
| #119: boot isolado com papéis mínimos | Restore nativo36tabelas/787linhas; PostgreSQL efêmero sem porta externa, HBA e role leitor mínimo verificados, API em quarentena; roles globais/Redis/credenciais antigas não importados |
| #119: segredos/custódia | Transporte age autenticado; chave exclusiva em controlador privado e secret de environment só no passo de destino; credenciais novas no provisioning; secret/environment removidos e ausência confirmada; nenhum segredo em Git/issues/artefatos/logs |
| #120: fences antes do worker | Reutiliza `reconciliation.py`, `recovered_demo.py`, `demo_backup.py` e `recovery_cycle_runtime.py`; acesso antigo invalidado, usuário/lab revogados e schedules/grants reconciliados antes de novas identidades e worker |
| #120: nenhuma reaquisição ambígua | Contratos/integradores recusam pendência externa/reserva ambígua e plano obsoleto; run nativa confirma fila antiga não executada, histórico protegido igual,1run/4testes Demo novos |
| #120: token recovery separado | Guardas/probe/API testadas na CI; boot nativo restrito antecede modo normal com conta/senhas/Redis novos; token recovery não é sessão normal |
| #120: falhas e rollback | Suítes de recuperação exercitam falhas por etapa, ownership/cleanup e rollback; no segundo restore nativo, erro PostgreSQL por plano obsoleto reverte sem mudar inventário e sem recibo de sucesso |
| #121: destino/recursos/autorização | Duas VMs Ubuntu24.04 novas na mesma run manual; hash de boot distinto, orçamento3restores/1run/4testes e aprovação literal de manifesto real, depois da preparação e antes da origem |
| #121: dados/fluxo/cutover | Origem normal verificada, depois parada/exportada/removida; segundo host autentica conjunto, restaura, reconcilia e verifica fluxo normal no endpoint interno;36tabelas/787linhas do snapshot e histórico congelado conferidos |
| #121: medição/encerramento | RPO0s após fence, RTO179,956s até fluxo normal interno pelos relógios UTC do provedor; rollback e cleanup nativos, secret/environment removidos; sem Lab/Wazuh derivado |
| #29: aceite do conjunto | Inventário/provisioning → quarentena/reconciliação → fluxo novo/cutover interno/cleanup comprovados na fonte fixada; limitações, falhas e diferenças de ambiente preservadas |

Os testes de contrato e falhas simuladas complementam as integrações reais
PG/Redis/API/worker da CI; o ensaio acima usa Docker/PostgreSQL/API/worker reais
entre VMs. Os dados de origem são uma fixture sintética não vazia, incluindo
histórico e pendências para verificar fences. `synthetic=true` permanece nos
resultados; nenhum recibo é apresentado como evidência defensiva.

Não se afirma recuperação de uma instalação humana específica, perda
inesperada, RPO/RTO garantidos, TLS/DNS público, escala ou operação contínua.
Backup/PKI/volumes humanos e rede qasrc preservados. As falhas Windows, primeiro
prazo inválido, candidato expirado e primeira falha de identidade permanecem
no registro, sem alterar histórico/aprovações para obter sucesso. Correções
de relógio/teste e carregamento de secret têm regressões, sem relaxar gates.

Procedimento reutilizável em
[operational-demo-recovery.md](../../operations/operational-demo-recovery.md).
Pacote/autorizações consumidos e recursos de ensaio encerrados. Estado final
das issues, último commit documental/mensagem e main local/remoto constam nos
comentários de encerramento; parar neste escopo, sem iniciar outra entrega.
