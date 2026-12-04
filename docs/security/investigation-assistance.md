# Contrato de assistência de investigação

A versão `aegis-assistance/1` (#139) é um contrato offline, com provedor
ausente por padrão. O inventário de 10/11/2026 previa assistência opcional.
O contrato atual não registra provedor na API e não introduz transporte,
armazenamento, credenciais ou dependência comercial.

- O chamador é responsável por selecionar eventos já autorizados da mesma
  investigação. O contrato aceita até 20 eventos sintéticos. Cada evento
  fornece ao provedor apenas sua posição e seu tipo fixo (`alert` ou
  `telemetry`). IDs, marcadores, contexto, corpo original e texto de logs não
  atravessam a fronteira. Tipos fora da lista são recusados.
- O retorno JSON admite somente índices de citações e até cinco hipóteses
  de até 400 caracteres. O limite do retorno é 8192 bytes. Citações repetidas
  ou fora do escopo invalidam a resposta. A aplicação obtém os fatos dos
  próprios eventos e calcula seus hashes localmente. Um hash identifica o
  conteúdo avaliado e não comprova autenticidade.
- Todo texto do modelo é hipótese, mesmo perto de uma fonte válida. Ele
  deve ser exibido como texto sem interpretação de HTML ou instruções.
  Um alerta citado indica o tipo do evento registrado. O veredicto continua
  sob o contrato determinístico em `domain/validation.py`.
- Falhas do provedor e respostas inválidas devolvem diagnóstico fixo.
  Mensagens do provedor e payloads não integram o diagnóstico. A aplicação
  não executa ações a partir do retorno.

## Condições para operação

A escolha humana do provedor deve preceder qualquer habilitação. Uma
integração real requer aprovação do destino, categorias de dados, retenção
e orçamento. O transporte precisa aplicar prazo, limite de resposta antes
de leitura integral, limite de concorrência e teto de gasto antes da
chamada, sem retries automáticos. Credenciais ficam sob controle do host,
fora dos dados enviados e dos registros. O contrato offline usa uma única
chamada por rascunho e não mede custos ou aplica limites de transporte.

A #140 prevê uma etapa explícita de armazenamento e revisão humana.
A validação pySigma faz parte da preparação de um rascunho, sem publicar
regras ou inferir implantação e eficácia.

## Prova local

```sh
PYTHONPATH=apps/api python -m pytest tests/test_assistance.py -q
```

As fixtures avaliam minimização, instruções em logs, hipótese sem fonte,
citações inválidas, falha do provedor e recusa de evidência real. O provedor
de fixture roda localmente. A prova não envolve serviço, implantação ou
ensaios de laboratório.
