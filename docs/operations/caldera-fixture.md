# Contrato offline da integração Caldera — #134

O AEGIS inclui um diagnóstico HTTPS de saúde para a versão fixada do Caldera
e um adaptador de fixtures exclusivamente sintéticas. O diagnóstico e as
fixtures funcionam de forma independente. A lista de operações e alvos
remotos autorizados continua vazia. A revisão da licença, do modelo de ameaças
e da fixture oficial de saúde foi aceita na #133.
[Revisão do fornecedor](../evidence/caldera-2026-12-03/README.md).

## Uso local em testes de contrato

O adaptador de fixtures implementa `prepare`, `execute` e `cleanup` do
contrato existente. A instância declara `connected=False`. Os testes fornecem
fixtures em memória associadas a uma combinação exata de laboratório, ativo
e comportamento. A lista inicia vazia. A preparação exige contexto sintético
e ID de execução preenchido.
Laboratório, ativo, comportamento, marcador e regra ficam vinculados ao ID
por um hash de escopo. Os horários mutáveis de início e fim continuam
disponíveis para correlação defensiva.
[Adaptador](../../apps/api/aegis/integrations/caldera_fixture.py) ·
[Contrato](../../apps/api/aegis/domain/contracts.py).

`prepare` cria o estado `PREPARED` e fixa o prazo. `execute` aplica o resultado
sintético de forma síncrona. `SUCCEEDED` confirma somente a execução simulada.
`FAILED`, `AMBIGUOUS`, `TIMED_OUT` e `CANCELLED` retornam `False`. O tempo desde
`prepare` e a duração declarada na fixture contam para o timeout. A duração é
simulada, sem espera real. `cancel` e `cleanup` encerram preparações pendentes
como `CANCELLED` se ainda estiverem no prazo. A repetição de chamadas conserva
o resultado terminal, inclusive o ambíguo.

O SQLite usa memória por padrão e um relógio monotônico. Para preservar o
estado entre instâncias, forneça explicitamente `state_path` em um diretório
privado e dedicado a fixtures, e encerre a instância com `close`. O diário em
arquivo usa tempo UTC e conserva prazo, última observação e estado entre
reaberturas. Uma observação anterior à última registrada vence uma preparação
pendente. Testes que injetam um relógio devem usar a mesma base de tempo em
todas as reaberturas. Transações serializam concorrência no mesmo diário. Uma
preparação pendente só avança para o resultado da fixture se a entrada atual
da allowlist corresponder à registrada. Recibos terminais permanecem legíveis
mesmo após retirar a fixture.

Em caso de erro de armazenamento, a chamada falha com `FixtureStoreError` sem
emitir recibo ou expor caminho e detalhe interno. Reabra o mesmo diário após
corrigir acesso ou contenção e consulte o estado pelo mesmo ID. O adaptador
recusa um arquivo SQLite alheio e não usa o banco, os journals ou a fila do
produto. O diário guarda ID sintético, hash de escopo, estado, resultado
esperado e dados de prazo. O hash vincula o escopo e o arquivo fica sob controle
do chamador.

`receipt` retorna o ID, o estado local e a marca sintética. A coleta e a
correlação de evidências continuam a cargo de um `TelemetryProvider`
independente e do validador de domínio. Os testes cobrem coleta indisponível,
coleta vazia e alerta independente correlacionado.
[Testes de contrato](../../tests/test_caldera_fixture_adapter.py).

```bash
PYTHONPATH=apps/api .venv/bin/python -m pytest -q \
  tests/test_caldera_fixture_adapter.py tests/integrations/test_caldera_adapter.py \
  tests/test_caldera_health_fixture.py tests/test_domain.py
```

## Validação em VM descartável

Em 14/12/2026, os quatro arquivos do comando acima passaram em uma VM QEMU/KVM
sem interface de rede externa, com Python 3.13.14 e kernel 6.19.10. Foram 110
testes aprovados em 1,78 s, com um aviso de depreciação do Starlette sobre o
HTTPX. A validação adicional usou HTTPS em loopback com um servidor de saúde
simulado. O cliente recusou o certificado sem confiança, recebeu HTTP 200
com o certificado de teste confiável e a credencial sintética válida, e
recebeu HTTP 401 com a credencial inválida. A VM e seus arquivos temporários
foram removidos ao final.

## Aceite

As fixtures exercitam o contrato local com resultados sintéticos. A #134
continua aberta para o contrato de operações externas por allowlist, estados
e cancelamento remotos e validação com fonte defensiva independente no
ambiente externo. A autenticação no servidor Caldera, o ensaio externo e a
implantação seguem pendentes. [#134](https://github.com/Buraddomoon/AEGIS/issues/134).
