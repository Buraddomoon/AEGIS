# Revisão documental do Caldera — #34 / #133

Revisão de 03/12/2026 sobre a base do AEGIS
`8a6b57b7ddb6715e8757ca3210a34eed2a594b23`. A busca por `caldera` em `apps/`,
`tests/` e `scripts/` retornou zero ocorrências. A integração continua como
item opcional no [roadmap](../../product/roadmap.md). A dependência de produto
[#25](https://github.com/Buraddomoon/AEGIS/issues/25) está fechada, com aceite
do cadastro e da seleção de laboratórios e ativos reconhecidos pelo AEGIS.

## Fonte revisada

- A API pública do GitHub retornou `5.3.0`, publicada em 24/04/2025, como a
  release estável mais recente daquele repositório na consulta. A tag resolve
  para `b24f6e7a99cab19cbf417009bda9b9c6c81abc31`, usado como referência desta
  revisão documental. [Release 5.3.0](https://github.com/apache/caldera/releases/tag/5.3.0).
- O GitHub identificou a licença do núcleo nessa revisão como Apache-2.0.
  O arquivo `LICENSE` corresponde ao blob Git
  `2bb9ad240fa04c8cf706a4901c4807878e90c2dc`. Plugins são repositórios separados
  e exigem revisão de procedência e licença próprios antes de eventual
  incorporação. [Licença do núcleo](https://github.com/apache/caldera/blob/b24f6e7a99cab19cbf417009bda9b9c6c81abc31/LICENSE),
  [descrição dos componentes](https://github.com/apache/caldera/blob/b24f6e7a99cab19cbf417009bda9b9c6c81abc31/README.md).
- A documentação oficial declara a API REST original obsoleta e indica a API
  v2. A árvore do commit fixado contém o pacote `app/api/v2`. O núcleo inclui
  um servidor de comando e controle, e o projeto recomenda mantê-lo em rede
  segura sem exposição pública. [Documentação da API](https://caldera.readthedocs.io/en/stable/The-REST-API.html#the-rest-api),
  [orientação de segurança do provedor](https://github.com/apache/caldera/blob/b24f6e7a99cab19cbf417009bda9b9c6c81abc31/README.md#security).

## Modelo de ameaças da fronteira proposta

No AEGIS, `ExecutionAdapter` prepara, executa e limpa um `ExecutionContext`.
`TelemetryProvider` e `DetectionProvider` fornecem coleções com disponibilidade
e completude próprias. A validação exige execução confirmada e alerta com a
regra esperada, correlacionado por laboratório, ativo, execução, marcador,
comportamento, natureza sintética e tempo. A procedência independente do alerta
é responsabilidade de quem entrega a coleção ao validador.
[Contratos](../../../apps/api/aegis/domain/contracts.py),
[correlação e vereditos](../../../apps/api/aegis/domain/validation.py),
[política de execução](../../security/safe-execution.md).

Os cenários abaixo são hipóteses para a fronteira externa. Os ativos sob revisão
são a identidade do lab e do ativo, a autorização, as evidências históricas e a
origem dos vereditos.

| Cenário | Consequência | Limite de confiança |
| --- | --- | --- |
| Catálogo ou metadado externo adulterado pede uma ação | Um usuário com acesso à importação ganha capacidade de execução | Importação fornece dados passivos. O subconjunto autorizado de operações, abilities e alvos Caldera está vazio. |
| Serviço externo ou credencial do provedor comprometidos | O provedor ganha acesso ao lab ou à autoridade do AEGIS | A integração está indisponível. A revisão documental envolve zero credenciais do provedor e zero concessões de privilégios. A configuração e a autoridade dos labs existentes pertencem ao AEGIS. |
| Operador ou resposta externa apresenta recibo como alerta | Relatórios registram uma detecção sem fonte defensiva | Um recibo documenta a execução. `DETECTED` requer alerta correlacionado de uma fonte defensiva independente. |
| Resposta perdida ou cancelamento ambíguo após efeito externo | Retentativa duplica efeitos ou libera um ativo ainda ocupado | A ambiguidade exige revisão e mantém a reserva. Para esta revisão documental, o estado de limpeza é inaplicável, pois houve zero efeitos remotos. |

## Evidência e pendências

| Verificação | Resultado |
| --- | --- |
| `gh api repos/apache/caldera/releases/latest`, consulta do commit da tag, licença e árvore Git | Versão, commit, licença e presença do pacote v2 conferidos. |
| `PYTHONPATH=apps/api <venv>/bin/python -m pytest tests/test_domain.py -q` | 17 aprovados, com um aviso de depreciação de Starlette/HTTPX. Exercitam o domínio existente com fixtures Demo em memória. |
| Contrato com fixtures oficiais do provedor | Pendente na [#133](https://github.com/Buraddomoon/AEGIS/issues/133). A inspeção da árvore e os testes Demo cobrem somente a revisão documental e o domínio AEGIS. |
| Adaptador e ensaio externo | [#134](https://github.com/Buraddomoon/AEGIS/issues/134) bloqueada. O adaptador solicitado automatizaria operações de uma plataforma de emulação adversária. Infraestrutura externa e autorização específica para ensaio também não estão comprovadas na entrega. Ensaio e implantação seguem pendentes. |

O aceite conjunto da [#34](https://github.com/Buraddomoon/AEGIS/issues/34)
permanece pendente.
