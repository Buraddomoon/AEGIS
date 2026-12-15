# Elastic Security

O perfil `elastic-security-9.4/1` consulta Elastic Security autogerenciado
no ramo Elastic Stack 9.4, edição Basic. Destina-se a um laboratório Linux e
um ativo do workspace padrão. A matriz oficial inclui SIEM no Basic. O ÆGIS
usa a API REST do Elasticsearch, sem empacotar componentes Elastic.
[Assinaturas autogerenciadas](https://www.elastic.co/subscriptions) e
[Elastic License 2.0](https://www.elastic.co/licensing/elastic-license).

Em 10/11/2026, o inventário da #35 registrava Wazuh como primeiro provedor e
não havia outro produto ou destino selecionado. A #26 entregou a revisão offline
de perfis Wazuh. A #35 escolheu Elastic para este perfil com validação por
fixtures, HTTPS em loopback e banco descartável. A conexão nativa e a implantação
dependem de uma autorização específica para o ambiente, a origem e os dados.

## Provisionamento

Antes de prover a conexão, confirme que o workspace é o padrão, que o laboratório
e o ativo reais são os do perfil e que existe autorização para consultar esse
ambiente. Provisione um espaço dedicado `aegis-<nome>` com alertas de uma regra
de consulta customizada revisada, além de um índice concreto `aegis-events-<nome>`
com os eventos do mesmo pipeline. A credencial do ÆGIS é uma API key Elasticsearch
com o privilégio `read` somente no alias `.alerts-security.alerts-<espaço>` e
no índice de telemetria. Separe a identidade que administra a regra e a ingestão.
[Alias do espaço](https://www.elastic.co/docs/solutions/security/detect-and-alert/query-alert-indices),
[coleta de alertas por API](https://www.elastic.co/docs/reference/integrations/elastic_security) e
[permissões PIT](https://www.elastic.co/docs/api/elasticsearch/operation/operation-open-point-in-time).

Defina `ELASTIC_SECURITY_PROFILE` com o caminho absoluto do JSON privado.
Use arquivos de propriedade do usuário da aplicação ou do root, com permissões
`0600` para o perfil e a chave e sem links simbólicos. Aponte `ca_file` para o
PEM da CA revisada e `api_key_file` para o valor **encoded** retornado pelo provedor.
Em Compose, monte os arquivos em modo somente leitura na API e no worker, em
caminhos idênticos acessíveis ao UID de runtime. Use uma origem HTTPS e um
endereço IP fixo do destino revisado. O exemplo usa valores reservados para
documentação.

```json
{
  "revision": 1,
  "url": "https://elastic.fixture.invalid:9200",
  "allowed_ip": "192.0.2.10",
  "ca_file": "/run/aegis/elastic-ca.pem",
  "api_key_file": "/run/aegis/elastic-key",
  "policy": {
    "schema_id": "elastic-security-9.4/1",
    "laboratory_id": "f44e07d2-31d8-4d24-a675-2418c161fff3",
    "asset_id": "cbcd7286-61ff-4aa8-aca3-ef2737113246",
    "host_id": "lab-host-fixture",
    "expected_rule": "fixture-detection-id",
    "space_id": "aegis-fixture",
    "telemetry_index": "aegis-events-fixture"
  }
}
```

A aplicação usa o IP fixo no transporte e verifica o certificado para o hostname
da origem com a CA revisada. Redirecionamentos, proxy ambiental e endereços de
loopback, link-local, multicast ou não especificados são recusados. A API não
recebe destino nem credenciais. A chave fica fora do escopo e dos relatórios.
Incremente `revision` a cada rotação, inclusive se os caminhos permanecerem iguais.

Em **Administração → Integrações**, o estado **Configurado · não verificado**
indica que o perfil local é legível e válido. **Desconectado** cobre perfil ausente
ou inválido e workspaces sem acesso a perfis do host. A página consulta o estado
local e a conectividade com o SIEM só é exercitada no escopo de coleta aprovado.

Um binding Wazuh existente mantém precedência. Sem ele, somente solicitações
novas para o par laboratório/ativo do perfil podem selecionar Elastic. A revisão
da campanha mostra espaço, host e regra esperada. O hash e a política inteira
são fixados no escopo revisado. Troca de perfil, CA, revisão ou binding invalida
o escopo Elastic anterior antes de nova consulta. Para desativar, retire o perfil
do ambiente da API e do worker. Solicitações antigas e evidências persistidas
mantêm seu escopo original.

## Contrato de consulta

| Atributo | Telemetria | Alerta Elastic Security |
| --- | --- | --- |
| Origem | Índice concreto revisado | Alias de alertas do espaço, com índice físico preservado |
| Identidade | `_index`, `_id` e `host.id` | `_index`, `_id` e `host.id` |
| Tempo | `@timestamp` com fuso | `kibana.alert.original_time` com fuso |
| Correlação | `labels.aegis_laboratory_id`, `labels.aegis_execution_id`, `labels.aegis_marker`, `labels.aegis_behavior` | As mesmas labels copiadas do evento pela regra de consulta |
| Regra | Ausente | `kibana.alert.rule.rule_id` |

O pipeline do laboratório deve gravar as labels de correlação e mapear cada uma
para consulta exata nas duas fontes. A regra de consulta deve preservar host,
labels e timestamp original. Valide esse mapeamento antes de operar e mantenha
os índices de sistema sob gestão do Elastic. A consulta retorna apenas os campos
da tabela. O adapter rejeita campos obrigatórios ambíguos, fuso ausente, identidade
divergente e índice de alerta fora do espaço. [Schema de alertas](https://www.elastic.co/docs/reference/security/fields-and-object-schemas/alert-schema)
e [regras de consulta](https://www.elastic.co/docs/solutions/security/detect-and-alert/custom-query).

Cada rodada abre um point in time por fonte, pagina com `search_after` usando
`_shard_doc`, exige o total exato em todas as páginas e solicita o encerramento
do PIT mais recente. Se o encerramento falhar, o PIT expira em 30 segundos.
A coleta opera em modo somente leitura, com até 25 páginas de 200 resultados
por fonte, 3 segundos por requisição, 8 MB por resposta e 16 MB por coleta.
A espera de ingestão é de 30 segundos com intervalo
de 2 segundos, limitada pelo prazo da execução. Timeout, paginação incompleta,
falha de shards, indisponibilidade ou respostas fora do perfil produzem
diagnóstico e não contam como um resultado vazio completo.
[Paginação com PIT](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/paginate-search-results)
e [encerramento do PIT](https://www.elastic.co/docs/api/elasticsearch/operation/operation-close-point-in-time).

O veredicto usa o validador do domínio. `DETECTED` exige confirmação da execução
e alerta do contexto e regra esperados. O prazo de ingestão deve ser satisfeito
para concluir uma busca negativa completa. Um alerta fora do prazo, uma regra
mal configurada ou um atraso de ingestão limita o que se pode inferir do resultado.
A validação offline cobre o contrato do adapter, o transporte TLS e a integração
local. Ela não mede a ingestão, o mapeamento ou as permissões efetivas de uma
instância real nem comprova eficácia de detecção.
