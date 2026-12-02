# Revisão de uma regra Wazuh de laboratório

Em 10/11/2026, o ÆGIS gerenciava versões Sigma e vínculos de planejamento. A
conversão offline em Lucene e o ensaio de consulta da #17 vieram depois. A #18
acrescenta revisão e implantação de uma regra por vez em um Manager descartável.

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
O adaptador recebe esses registros de um chamador host-only confiável. O ensaio
usa identidades distintas de teste e vincula a confirmação humana ao SHA-256 do
pacote. A API e o worker ficam fora da execução e das permissões de escrita.

## Validação, implantação e rollback

- Revisar um Manager descartável e autorizar explicitamente a sessão de
  validação. No clone autorizado, conferir arquivo ausente, ID livre e
  carregamento pelo ruleset. Validar o XML exato com `wazuh-analysisd -t` e o
  resultado com `wazuh-logtest` nas amostras positiva
  `{"aegis_lab_review_probe":"issue-18-v1"}` e negativa
  `{"aegis_lab_review_probe":"issue-18-v2"}`. A saída negativa deve comprovar
  que o engine processou a amostra e a regra `100201` não correspondeu. Um erro
  de execução seria uma falha do ensaio. [Ferramenta oficial](https://documentation.wazuh.com/current/user-manual/reference/tools/wazuh-logtest.html).
- O [adaptador](../../apps/api/aegis/operations/wazuh_rule_deployment.py) grava
  a intenção em SQLite sob lock exclusivo antes da publicação atômica do arquivo.
  Confere o inventário do Manager, os bytes e o estado carregado. O registro da
  intenção impede replay e mantém a reserva em caso de falha. O journal registra
  fases, hash do pacote, aprovador e hashes das evidências.
- O rollback retira somente o arquivo dedicado que conserva o SHA-256 aprovado,
  reinicia o mesmo Manager e verifica a configuração anterior. Em caso de drift,
  a etapa de escrita para e o journal conserva a reserva para conciliação. A
  intenção autoriza recuperação do efeito mesmo após vencer a janela de aplicação.
- O [comando host-only de ensaio](../../scripts/wazuh_rule_assay.py) usa a imagem
  já disponível fixada em `labs/wazuh/images.json`, sem pull. O contêiner próprio
  opera sem rede, sem portas e com os arquivos de configuração e regras montados
  somente para leitura. O script atua por ID e label exclusivos, com mount e
  argumentos fixos. O Manager carrega uma regra de controle própria (`100202`)
  e o perfil de teste. Os arquivos originais dos laboratórios ficam fora da operação.
- O ensaio injeta três amostras sintéticas pelo socket local do motor. Antes e
  depois do rollback, o alerta de controle prova processamento do lote. Com a
  regra instalada, o Manager grava o alerta `100201` para a amostra positiva e o
  controle `100202`. O logtest verifica positiva e negativa em sessões novas.
  As evidências se restringem ao engine e ao lote sintético desse Manager.

Em uma nova sessão especificamente autorizada, use UUID inédito para preparar
o Manager e receber o manifesto e o hash. Confirme esse hash com o revisor antes
de `finish`. O comando aplica, verifica, reverte e remove o contêiner ao terminar.
Em caso de interrupção, use `recover` com o mesmo UUID para concluir a recuperação
do efeito registrado. Os comandos mantêm provas no diretório privado `.local`.

```sh
.venv/bin/python scripts/wazuh_rule_assay.py prepare --attempt <UUID> --confirm-disposable-manager
.venv/bin/python scripts/wazuh_rule_assay.py finish --attempt <UUID> --confirm-package-sha256 <SHA-256>
.venv/bin/python scripts/wazuh_rule_assay.py recover --attempt <UUID>
```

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
Lint e formatação passaram nessa etapa inicial.

O ensaio autorizado posterior confirmou a validação oficial, uma aplicação, um
alerta da regra candidata e rollback verificado. [Provas e limites do aceite #18](../evidence/wazuh-rule-deployment-2026-12-02/README.md).
