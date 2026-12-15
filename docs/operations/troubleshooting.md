# Diagnóstico

| Sintoma | Verificação e recuperação |
|---|---|
| Tela de login sem usuário | `make bootstrap`; não existe credencial padrão |
| Login HTTP 503 | Verificar Redis e `/api/v1/health/ready`; limitador falha fechado |
| Login HTTP 429 | Aguardar TTL de até 5 minutos; não desativar limite global |
| Mutação HTTP 403 | Conferir papel, cookie/CSRF e PUBLIC_ORIGIN; usar a mesma origem, não alternar localhost/IP |
| Campanha permanece na fila | `docker compose logs worker`; banco conserva o job; aprovação/deadline podem expirar antes do claim |
| Worker sem heartbeat recente | Abra o diagnóstico operacional para distinguir a falta de heartbeat da indisponibilidade do Redis |
| Início HTTP 409 | Aprovação vencida, configuração mudou ou laboratório reservado; inspecionar execução anterior e criar nova solicitação quando necessário |
| CLEANUP_FAILED | Ler erro/instrução e revisar ambiente; Demo permite confirmar revisão em Laboratórios; não apagar a reserva via SQL sem análise |
| Wazuh desconectado | Configuração ausente é estado esperado no Demo; não criar dados de conexão fictícios |
| Wazuh teste falha | Verificar IP fixado, certificado/hostname, CA e credenciais de leitura; nunca usar verify=False |
| Portas de dev não aparecem | Redes internas Docker não publicam portas em algumas versões; usar `infra/compose.dev.yml`, sem abrir portas em 0.0.0.0 |
| E2E Firefox falha | Confirmar Firefox instalado e AEGIS_BROWSER_PATH; logs em .local/e2e e screenshot failure.png; não desabilitar sandbox |
| Novo advisory no audit | Revisar origem, versão e caminho; corrigir ou documentar análise concreta. Não ignorar IDs desconhecidos |

O Redis do host inicial emite aviso sobre overcommit de memória. Não alteramos sysctl do host nem controles de segurança. A demonstração utiliza Redis pequeno, sem persistência necessária; PostgreSQL mantém a fila. Avaliar configuração do host em implantação administrada própria.

## Diagnóstico operacional

Operadores e administradores podem consultar `GET /api/v1/operations/diagnostics`
com uma sessão válida. A leitura usa PostgreSQL em `REPEATABLE READ, READ ONLY`
e uma consulta Redis com limites de conexão e I/O de 1 s, sem retry. Cada
consulta SQL do diagnóstico tem limite de 1 s, incluindo espera de até 250 ms
por lock. A sessão autenticada é verificada antes do snapshot. Se PostgreSQL
estiver indisponível ou o snapshot exceder seu limite, a API devolve HTTP 503
e omite contagens. Em caso de falha no Redis, as contagens do PostgreSQL
continuam disponíveis e o estado do worker fica inconclusivo.

| Observação | Interpretação e próximo passo |
|---|---|
| Heartbeat do worker | O processo renova uma chave compartilhada a cada 5 s, com validade de 15 s. O sinal observa ao menos um processo publicador. Consulte a fila e o heartbeat de cada execução para avaliar progresso. |
| Espera e pressão na fila | A idade usa o consumo da aprovação, quando conhecido. O painel sinaliza 30 s de espera ou prazo vencido, e avisa a partir de dez jobs. Esses limiares locais orientam a inspeção da fila. Os prazos e a revalidação continuam a cargo do worker. |
| Execução ativa sem heartbeat recente | O último registro tem 30 s ou mais ou está ausente. Inspecione os passos persistidos e a guarda de recuperação. |
| Falha de limpeza com reserva | A execução está em `CLEANUP_FAILED` e o laboratório aponta para o mesmo job. Mantenha a reserva e use o procedimento administrativo aplicável. Para Linux, solicite recuperação verificada do job original. |
| Falha ou timeout | O painel mostra execuções em `FAILED` ou `TIMED_OUT` nas últimas 24 h. Consulte a linha do tempo e o estado da limpeza antes de considerar uma nova solicitação. |
| Coleta com disponibilidade limitada | Mostra flags persistidas nas últimas 24 h, com tentativas, duração, espera de ingestão aprovada e janela quando registrados. Consulte o binding revisado e o orçamento da execução. Uma janela curta também pode ocorrer quando uma coleta positiva termina antes do horizonte. |

As contagens têm teto de 100 por categoria, sinalizado com `+` quando há mais
registros, e o painel exibe até cinco detalhes por categoria. A idade da fila
pode estar indisponível em registros sem timestamp de enfileiramento. A API
expõe estados e identificadores de laboratório, execução e teste. Os logs de
falha da API contêm o `X-Request-ID` gerado pelo servidor e o status HTTP para
correlação local. Nenhum nome de usuário, corpo de requisição, eventos brutos,
texto livre do coletor ou credenciais entra no diagnóstico. As leituras são
locais, sem sondar fontes externas, enviar notificações ou alterar reservas.

Os sinais descrevem condições operacionais e dados ausentes. Os relatórios de
execução conservam os vereditos e evidências defensivas ou sintéticas originais.

### Reproduzir falhas no Demo descartável

Com Docker, Firefox e as dependências Web do repositório, construa uma imagem
com etiqueta dedicada. O ensaio usa as imagens locais `postgres:17-alpine` e
`redis:8-alpine`.

```bash
aegis_observability_image="aegis-observability-review:$(git rev-parse --short HEAD)"
docker build --tag "$aegis_observability_image" .
node apps/web/operational-diagnostics-assay.mjs "$aegis_observability_image"
```

O [ensaio](../../apps/web/operational-diagnostics-assay.mjs) cria uma rede e um
banco próprios, inicializa as contas efêmeras e oferece a API só em loopback.
Ele encerra o worker, aguarda o aviso da fila, inicia dois workers concorrentes,
simula falha de limpeza no adaptador Demo, interrompe Redis e PostgreSQL e
verifica a retomada, a reserva e o relatório. O resumo e as capturas ficam no
diretório privado `.local/aegis30-*/`. O script remove apenas os containers,
volumes e rede que criou. Execute-o fora de um laboratório real.

## Caldera

O adaptador da #134 mantém o Caldera desconectado da execução e da coleta
defensiva. O único diagnóstico do adaptador é `check_health`, uma leitura da
rota de saúde da versão fixada em 5.3.0. O diagnóstico exige uma origem HTTPS
e uma credencial configuradas, com redirecionamentos e proxies de ambiente
desativados. O formato da resposta e as falhas HTTP, de transporte e de
decodificação têm cobertura por mocks. A autenticação perante uma instância
real segue sem validação.

| Comportamento | Resultado da revisão offline |
| --- | --- |
| Preparar ou executar | `prepare` rejeita escopos fora da allowlist e sinaliza execução desconectada para os demais. `execute` devolve `False` sem solicitar uma operação. |
| Coletar evidências | A coleta retorna indisponível, incompleta e vazia. Identificadores de laboratório, ativo e execução precisam de procedência própria para correlação. |
| Interpretar o diagnóstico ou um recibo | O sucesso do diagnóstico comprova somente a resposta de saúde. O estado `DETECTED` exige execução confirmada e alerta correlacionado de uma fonte defensiva independente. |
| Confirmar cancelamento | `cleanup` informa falha de confirmação. O estado remoto e a limpeza seguem indeterminados. |

Os caminhos do rascunho para disparo, coleta e cancelamento remoto foram
desativados. Eles careciam de vínculo verificável com a identidade do ativo,
a autorização do escopo e a execução externa. A confirmação dos estados
remotos, o tratamento de efeitos ambíguos em uma operação real e o ensaio de
laboratório continuam pendentes na #134.

Execute os testes de contrato com o ambiente de desenvolvimento do AEGIS.
O teste HTTP usa o transporte em memória do HTTPX e respostas simuladas.

```bash
PYTHONPATH=apps/api .venv/bin/python -m pytest -q \
  tests/integrations/test_caldera_adapter.py tests/test_caldera_health_fixture.py tests/test_domain.py
```

O relatório da #133 documenta a origem da fixture de saúde e os vereditos esperados.
O contrato sintético da #134 cobre estados, prazos e recibos locais.
[Relatório de validação](../evidence/caldera-2026-12-03/README.md).
[Contrato offline](caldera-fixture.md).
