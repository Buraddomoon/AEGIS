# Aceite da implantação delimitada de regra Wazuh

Em 02/12/2026, o ensaio `765466ce-c492-4970-9511-b2df5e6a1b48` terminou como
`RULE_DEPLOYMENT_VERIFIED_CLEANED`. Houve uma aplicação autorizada e um rollback
no mesmo Manager Wazuh `4.14.9`. Todos os eventos do ensaio eram sintéticos.
O aceite cobre a [#18](https://github.com/Buraddomoon/AEGIS/issues/18),
o [contrato da #90](https://github.com/Buraddomoon/AEGIS/issues/90) e
o [adaptador da #91](https://github.com/Buraddomoon/AEGIS/issues/91).

## Validação e efeito observado

- O responsável autorizou um Manager descartável e confirmou separadamente o
  SHA-256 do pacote antes da escrita. O teste usou solicitante e aprovador
  distintos, com papéis de operador e administrador e janela de 15 minutos.
- `wazuh-analysisd -t -d` confirmou a leitura do XML específico de validação e
  retornou 0 sem avisos. O XML candidato `100201` foi validado fora do ruleset
  ativo do Manager. O ID ficou ausente no baseline e voltou a ficar ausente
  após o rollback.
- O alerta de controle `100202` do próprio Manager apareceu nos três estágios.
  A amostra positiva correspondeu a `100201` no `wazuh-logtest` somente após
  a aplicação. O motor também gravou um alerta JSON `100201` dessa amostra
  no lote aplicado. A amostra negativa foi decodificada como JSON e não
  correspondeu à regra candidata.
- O journal gravou `APPLY_INTENT`, `APPLIED`, `ROLLBACK_INTENT` e `ROLLED_BACK`.
  Foram conferidos os hashes das provas e a identidade do pacote no journal.
  Após o rollback, o arquivo dedicado estava ausente e o contêiner foi removido.
  A verificação final encontrou zero contêineres do ensaio ou da regressão.

| Estágio | Regras dos alertas do lote | Positiva no logtest | Negativa no logtest |
| --- | --- | --- | --- |
| Baseline | `100202` | sem `100201` | sem `100201` |
| Aplicação | `100201`, `100202` | `100201` | sem `100201` |
| Rollback | `100202` | sem `100201` | sem `100201` |

| Registro | SHA-256 |
| --- | --- |
| XML da regra | `3636c2872e386ca1a2538226149c1c6677b152007504ad4f8111f3c0a26c9417` |
| Pacote revisado | `67a08e6bbf4af669120f4cb454bf9da51bd31a45d9199829556fcda7c38cc94c` |
| Validação oficial | `11f1c72a01901ab58744351092c2c10588c0f4cd0471de82ad8bbc58f65b4771` |
| Baseline | `f284a41afe5f0912ed9f0989d4a552081e819f075918abdf6fc5d229178e87c4` |
| Aplicação | `85597fbb2f5e0f524d05ffaf84002befe10e4f90751bef71276088ba813b2546` |
| Alerta JSON `100201` | `2d583d661adf2dc44523c124990c4e3fd405ebe9d3a4db4e15c7e53e52a15d50` |
| Rollback | `96a67e719c5502cb2e1dc84932620f87d56f1c9f5488a18c00fb3a98d0b628df` |
| Encerramento | `ad0624053a1dd4aa9708e5cbd506e9f34e558a998e2f196a484896e8bd557b86` |

A imagem local foi conferida pelo digest
`sha256:3561b33f8d1edf3d3b05e1819fa9a47fd28d6536787793d1840bfdf1172359ff`.
O contêiner ficou sem rede e sem portas publicadas, com arquivos dedicados
montados somente para leitura. As amostras chegaram direto ao motor pelo socket
local. O resultado cobre a regra nesse Manager e nessas amostras. O ensaio
ocorreu fora do Demo, do Indexer e dos ambientes originais. Os dados brutos e o
journal permanecem em `.local/wazuh-rule-assay/` no host. A aprovação do pacote
foi consumida.

## Regressão e falhas verificadas

```sh
.venv/bin/pytest -q --tb=short tests/test_wazuh_rule_package.py tests/test_wazuh_rule_deployment.py tests/test_rule_links.py tests/test_sigma_analysis.py tests/test_sigma_readiness.py tests/test_sigma_index.py tests/test_wazuh_profiles.py
make lint
.venv/bin/python scripts/check_staged.py
.venv/bin/python scripts/check_release.py
```

A regressão local passou com 145 testes em PostgreSQL 17 e Redis 8 descartáveis,
com um aviso de depreciação do Starlette TestClient. Trinta e quatro testes
cobriram o contrato e o adaptador, incluindo drift, falha de reinício, recuperação
após revogação e preservação de uma regra preexistente. A primeira execução das
fixtures detectou que o Manager simulado tratava qualquer XML como o candidato.
O teste foi corrigido para observar o arquivo dedicado. Lint, revisão de staged e
release check passaram.

Seis tentativas de preparação do Manager terminaram antes da aplicação e com
remoção dos respectivos contêineres. Houve diagnóstico de `chown`, permissão de
leitura do `internal_options.conf`, regras padrão carregadas por fallback com
listas CDB ausentes, categoria syslog ausente no ruleset reduzido e captura
incompleta da saída do `wazuh-logtest`. O arquivo dedicado recebeu uma única
aplicação no ensaio final. A primeira regressão da #90 também registrou falha de
autenticação no PostgreSQL local, resolvida com serviços descartáveis.

O contrato foi publicado em `e31e15911e4e237184a56d9b06f34312b0262ab9`. O código
do adaptador e do ensaio foi publicado em `ab277af83b7c825a66f6bafbf7a2e5f4acf189f9`,
a mesma revisão usada na aplicação e no rollback. [CI do contrato](https://github.com/Buraddomoon/AEGIS/actions/runs/46958864775) · [CI do adaptador](https://github.com/Buraddomoon/AEGIS/actions/runs/46961309915).
