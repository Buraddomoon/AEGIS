# Primeira campanha Windows — #32

Em 03/12/2026 o ÆGIS concluiu uma campanha real de marcador benigno em uma VM
Windows própria. O estado foi `COMPLETED`, o cleanup foi `CLEANED` e o veredicto
foi `INCONCLUSIVE`, com `synthetic=false`. A auditoria nativa registrou o evento
Security 4663 correspondente ao arquivo escrito. A campanha usou somente essa
fonte de telemetria, com `alerts_available=false` e zero técnicas ATT&CK.

## Escopo e proveniência

- #128 especificou VM, preflight, protocolo, efeito e recuperação em `e9fc0c5`.
  O programa fixo e o runner entraram em `90f5c43`. A campanha, a migração
  explícita, a coleta e a interface entraram em `9790417`.
  [Desenho](../../security/windows-lab-design.md) · [Operação](../../operations/windows-runner.md)
- O proprietário autorizou até três jobs padrão `windows-2025` de 15 minutos
  e uma campanha na VM local. Houve dois jobs Windows, ambos bem-sucedidos,
  com três casos nativos cada. Cobriram schema fechado, efeito/recibo/cleanup,
  fence após reinício e término de processo suspenso quando o supervisor é
  encerrado. A CI usou apenas dados descartáveis. [CI do runner](https://github.com/Buraddomoon/AEGIS/actions/runs/47115389867)
  · [CI da integração](https://github.com/Buraddomoon/AEGIS/actions/runs/47118336026)
- A VM KVM de avaliação Standard Core x64, build `26100.32230`, teve 2 vCPU,
  4 GiB de RAM e 64 GiB de disco lógico. O encaminhamento foi somente loopback
  no host para a NIC privada do guest, em rede de usuário restrita. O executor e
  o coletor usaram contas locais distintas. A sessão usou mídia oficial, sem
  compra nem ativação externa do guest. [Download oficial da avaliação](https://www.microsoft.com/en-us/evalcenter/download-windows-server-2025)
- Antes do efeito, o preflight mTLS confirmou a identidade e a build. As
  negativas de pin incorreto e certificado cliente ausente foram recusadas.
  A API e o worker usaram PostgreSQL/Redis descartáveis no host, separados do
  diário da VM Windows e dos volumes dos laboratórios existentes.

## Resultado nativo e verificação da interface

| Prova | Resultado |
| --- | --- |
| Run | `481413e2-4500-47db-bd45-6241f19d395d`, uma solicitação, aprovação segregada e um dispatch durável |
| Efeito | Um processo fixo, 43 bytes, de `13:42:52.269009Z` a `13:42:52.310833Z`, conforme recibo |
| Telemetria | Um evento `Microsoft-Windows-Security-Auditing` 4663, escrita do marcador do job, correlacionado por ativo, SID, processo, caminho e tempo |
| Negativa de correlação | O mesmo evento com objeto divergente foi recusado offline. O registro original foi preservado |
| Veredicto | `INCONCLUSIVE`, execução confirmada e observação nativa disponível, sem regra/fonte de alerta |
| Cleanup | `CLEANED`, reserva liberada, zero entradas no diretório de marcadores e diário preservado |
| Interface | Firefox em 1440 px e 390 px, zero erros JS. Abriu o detalhe da própria run e conferiu a plataforma Windows, a auditoria 4663 e a ausência de fonte de alertas |

O ensaio executou o fluxo normal de cadastro, preflight, autorização, escopo,
aprovação, fila, dispatch, coleta e limpeza. O supervisor de QA chamou a API
em processo com `TestClient`. A conexão mTLS do worker cruzou a interface da VM
real. O navegador leu o mesmo resultado de uma API de conferência limitada ao
loopback do host. O controlador registrou uma execução, um dispatch, uma limpeza
e um evento, com o laboratório revogado e a reserva liberada. As contas próprias
do controlador e da VM foram desativadas. Ao final havia zero sessões próprias,
zero listeners do ensaio e zero containers ou processos do ensaio em execução.

## Integridade e limites

As provas brutas ficaram em diretório privado do host, junto do disco da VM
desligada. Os valores abaixo permitem conferir os artefatos autorizados.

| Artefato | SHA-256 |
| --- | --- |
| ISO oficial usado | `7b052573ba7894c9924e3e87ba732ccd354d18cb75a883efa9b900ea125bfd51` |
| Binário fixo compilado para a VM | `6c3f36b442dafbdac076ad5e469ac998570381d1e799da37da1de571048cdf3c` |
| Marcador observado | `277198495d9cd252cee4eba6ace9170e9f37d6385f7d9daf362c111e9d289de3` |
| Detalhe JSON da campanha | `18755ec3e0527d4d2e4b8c0fd080a3dc8e2b7c57d5b5f93cc8fc534e4b3fe608` |
| Recibo do executor | `d1de380829ebb80dff4395f51207181028956d4def3db3cd0c8005ab652d91d3` |
| Registro de cleanup | `578e82ef2b8724372c84fb90bc842539ae97f12d6315ea34abc38f2eb9c88dfe` |
| Evento exportado pelo observador na VM | `320cee7fb1b7a2fd47195d5f1d2a7718c3d39d2da16f1d54a0618c97af257fdf` |
| Evento normalizado persistido | `e92767803da5024813421a4902818505d66173351e7810e21fa08afc96de77a9` |
| Verificação no Firefox | `60d925156fdc1dc9acdd0f4cc14639849dc90963f6d44cfde506cd3cefde60c3` |

A tentativa original de verificação do controlador já havia gravado o resultado,
revogado o lab e encerrado as sessões quando uma asserção recusou o vínculo do
veredicto à telemetria. O verificador corrigido em `a6dfc79` confirmou offline o
mesmo JSON, o vínculo à telemetria e a negativa de correlação, sem repetir o
efeito. Os agendamentos iniciais do guest permaneceram `Ready`. A retomada
iniciou processos de uso único nas mesmas identidades segregadas. O teardown
corrigiu uma divergência no nome da conta do observador e confirmou a limpeza.

Os testes locais passaram em grupos complementares de 66, 89 e 39 casos Python,
com sobreposição, além de 17 testes de interface. O primeiro grupo de integração
teve uma falha de autenticação do banco de teste e uma divergência de nome de
constraint, corrigidas na validação descartável. A primeira CI da integração
identificou mudança no inventário do upgrade histórico. `a6dfc79` manteve a
migração sem inserção e moveu a definição para seed host-only opt-in. A regressão
de upgrade e o seed idempotente passaram no banco descartável. [CI da primeira integração](https://github.com/Buraddomoon/AEGIS/actions/runs/47118337559)
· [CI da correção](https://github.com/Buraddomoon/AEGIS/actions/runs/47120134445)

O ensaio foi encerrado nesse perfil. A autorização de efeito único foi consumida.
O ambiente de prova ficou desligado, sem implantação no Demo ou acesso aos labs
Linux/Wazuh originais. O disco com diário e eventos ficou retido em custódia local.
