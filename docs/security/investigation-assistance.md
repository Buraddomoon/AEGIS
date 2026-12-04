# Assistência de investigação

O inventário de 10/11/2026 previa assistência opcional. A entrega #37 usa
um provedor de demonstração local, desligado por padrão. O núcleo segue
independente de IA comercial.

## Operação do perfil sintético

Em uma instância de teste própria, defina `INVESTIGATION_ASSISTANCE_DEMO=true`
na API para selecionar o provedor local. Um operador ou administrador do
workspace pode abrir uma execução sintética concluída e escolher **Gerar
rascunho de investigação**. O endpoint usa a sessão, CSRF, autorização do
workspace e limite de dez solicitações por minuto por conta. O rascunho é
efêmero e a geração não grava regras nem modifica a execução.

A tela apresenta os fatos com ID e hash do evento e deixa as hipóteses em
uma seção própria. O YAML proposto passa pelo parser pySigma existente. Para
registrar a regra experimental no inventário, o operador precisa revisar o
texto, marcar a confirmação e clicar em **Salvar versão Sigma**. A importação
valida novamente o YAML e registra o ator e o hash pela auditoria existente.
A regra fica no inventário para revisão posterior, sem publicação no SIEM.
A sintaxe validada não comprova detecção ou eficácia.

## Fronteira do contrato

- O perfil `aegis-assistance/1` seleciona até 20 evidências defensivas
  registradas da execução sintética autorizada. O provedor recebe apenas os
  tipos fixos (`alert` ou `telemetry`) em ordem. A posição é a referência de
  citação. IDs, hashes, marcadores, contexto, corpo original e texto de logs
  ficam no ÆGIS. Tipos fora da lista e fontes reais são recusados.
- O retorno JSON admite índices de citações, até cinco hipóteses de até
  400 caracteres e uma regra Sigma opcional. O limite total é 8192 bytes.
  Citações repetidas ou fora do escopo invalidam a resposta. Os fatos são
  preenchidos com metadados persistidos. O hash da prévia permite comparar
  seu conteúdo, e o hash do YAML corresponde ao da importação.
- O texto do provedor permanece como hipótese mesmo com fontes válidas.
  A interface renderiza o retorno como texto. Um alerta citado indica o
  tipo do evento registrado. O veredicto pertence ao contrato determinístico
  em `domain/validation.py`.
- Respostas inválidas e falhas devolvem diagnósticos fixos. Mensagens do
  provedor e payloads ficam fora do diagnóstico. O provedor não dispõe de
  ferramentas para executar ações nem recebe credenciais.

## Integração externa

Uma integração real exige escolha humana do provedor e aprovação de destino,
categorias de dados, retenção e orçamento. Antes de habilitar um transporte
externo, aplique prazo, limite de resposta antes da leitura integral, limite
de concorrência e teto de gasto antes da chamada. Credenciais ficam sob
controle do host, fora dos dados enviados e dos registros. O perfil local
chama uma função em memória e não possui transporte externo ou cobrança.

## Verificação

```sh
.venv/bin/python -m pytest tests/test_assistance.py tests/test_sigma_analysis.py -q
npm --prefix apps/web test
npm --prefix apps/web run build
```

Execute os testes Python em PostgreSQL e Redis descartáveis conforme o
[guia de testes](../development/testing.md). As fixtures avaliam minimização,
injeção em logs, hipóteses, citações, falhas e parsing. O teste de API gera
uma prévia e confere a ausência de gravação antes da importação explícita.
O teste React exercita a confirmação de revisão e renderização como texto.
