# Revisão de uma regra Wazuh de laboratório

Em 10/11/2026, o ÆGIS gerenciava versões Sigma e vínculos de planejamento. A
conversão offline em Lucene e o ensaio de consulta da #17 vieram depois. Este
procedimento define o contrato offline da #90. A validação pelo motor e a
implantação da #91 seguem pendentes.

## Pacote candidato

O perfil `wazuh-rule-xml/1` fixa o Manager Wazuh `4.14.9` e o arquivo
`/var/ossec/etc/rules/aegis_lab_review_probe.xml`. A regra candidata `100201`,
nível 3, usa o decoder `json` e corresponde ao campo `aegis_lab_review_probe`
com valor literal `issue-18-v1`. O ID precisa estar livre no ruleset do destino.
A regra histórica `100200` fica fora da operação. O UUID do laboratório e o UUID
do Manager identificam uma instância isolada. O hash do inventário privado deve
fixar identidade, versão, configuração de carregamento e baseline do ruleset.
O arquivo dedicado precisa estar ausente antes da inclusão.

O [contrato](../../apps/api/aegis/integrations/wazuh_rule_package.py) aceita os
bytes exatos da regra candidata e rejeita XML diferente, YAML Sigma, consultas
Lucene e versões diferentes do perfil. O pacote inclui ID da operação, IDs do
solicitante e do destino, hash do inventário, XML, hash dos bytes, diff de criação
e ação de rollback. O SHA-256 do documento segue a serialização canônica do ÆGIS.
Campos do pedido e valores Sigma jamais selecionam arquivos, comandos ou URLs.

O [guia de regras customizadas do Wazuh](https://documentation.wazuh.com/current/user-manual/ruleset/rules/custom.html)
documenta a faixa de IDs, o diretório de regras customizadas e o restart do
Manager para ativação. A [referência XML](https://documentation.wazuh.com/current/user-manual/ruleset/ruleset-xml-syntax/rules.html)
documenta `decoded_as`, `field` e PCRE2. O [código do tag v4.14.9](https://github.com/wazuh/wazuh/blob/v4.14.9/src/analysisd/analysisd.c)
mostra o carregamento de regras no modo `-t`. A leitura dessas fontes e o parse
XML local são evidências de preparação.

## Revisão e autorização

O solicitante deve estar ativo como operador ou administrador. Um administrador
ativo distinto confirma o hash do pacote e a referência à validação oficial
daquele pacote. A aprovação vale por até 15 minutos, com vencimento exclusivo.
O contrato revalida as identidades, os papéis, a janela, o destino, o hash do pacote
e a referência à evidência. Os registros precisam vir de sessão autenticada e
armazenamento confiável, com revisão independente do inventário. O hash
garante vínculo aos dados revisados. A autenticidade depende desses controles.
O contrato offline tem apenas modelos e verificações. API, armazenamento de
aprovações, journal de consumo e execução pertencem à integração futura.

## Validação e rollback pendentes

- Revisar um Manager descartável e autorizar explicitamente a sessão de
  validação. No clone autorizado, conferir arquivo ausente, ID livre e
  carregamento pelo ruleset. Validar o XML exato com `wazuh-analysisd -t` e o
  resultado com `wazuh-logtest` nas amostras positiva
  `{"aegis_lab_review_probe":"issue-18-v1"}` e negativa
  `{"aegis_lab_review_probe":"issue-18-v2"}`. A saída negativa deve comprovar
  que o engine processou a amostra e a regra `100201` não correspondeu. Um erro
  de execução seria uma falha do ensaio. [Ferramenta oficial](https://documentation.wazuh.com/current/user-manual/reference/tools/wazuh-logtest.html).
- A integração da #91 precisa usar privilégio restrito à criação e retirada do
  arquivo dedicado e ao reinício do Manager descartável revisado.
  Aplicação e worker ficam fora da custódia dessas permissões. O efeito exige
  autorização operacional específica além da aprovação do pacote.
- Antes da escrita, registrar intenção exclusiva e durável, vincular operação ao
  inventário e revalidar a ausência do arquivo. Após a escrita, conferir bytes e
  estado carregado. Em erro ambíguo, preservar journal e reservar o alvo. Para
  rollback, retirar apenas o candidato que ainda possuir o hash aplicado,
  reiniciar e verificar a configuração anterior. Se houver drift, suspender
  nova escrita e preservar os dados para conciliação. Uma recuperação de efeito
  já registrado continua necessária após o vencimento da aprovação inicial.
- O aceite do pai exige evidência autorizada de efeito e rollback. A validação
  de configuração e as amostras da sandbox têm alcance limitado ao ruleset e
  ficam separadas de um alerta obtido pelo pipeline defensivo do laboratório.

## Verificação offline de 02/12/2026

```sh
.venv/bin/pytest -q --tb=short tests/test_wazuh_rule_package.py tests/test_rule_links.py tests/test_sigma_analysis.py tests/test_sigma_readiness.py tests/test_sigma_index.py tests/test_wazuh_profiles.py
make lint
```

A execução com PostgreSQL 17 e Redis 8 descartáveis teve 137 testes aprovados,
26 deles do novo contrato, e um aviso de depreciação do Starlette TestClient.
Os dois contêineres de teste foram removidos. Na primeira execução, 114 testes
passaram e 23 pararam na preparação por falha de autenticação no PostgreSQL
local. O ambiente descartável permitiu repetir a mesma seleção integralmente.
Lint e formatação passaram. O aceite oficial no Wazuh `4.14.9` aguarda destino
descartável revisado e autorização própria.
