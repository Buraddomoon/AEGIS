# Autorização

| Operação | Administrador | Operador | Visualizador |
|---|---|---|---|
| Consultar catálogo/campanhas/resultados/regras/relatórios | sim | sim | sim |
| Criar campanha, solicitar/iniciar/cancelar execução | sim | sim | não |
| Importar/versionar Sigma | sim | sim | não |
| Aprovar/rejeitar escopo | sim | não | não |
| Autorizar/revogar laboratório e rever cleanup | sim | não | não |
| Gerenciar usuários, testar Wazuh e consultar auditoria | sim | não | não |

O backend verifica papel e associação antes de consultar dados privados. Usuários com acesso ao mesmo workspace compartilham as campanhas desse workspace. Os controles de interface refletem as permissões verificadas no servidor.

Aprovação referencia uma solicitação, hash do escopo, aprovador, expiração e duração 10–300s; validade 1–60min. A UI oferece 15min por padrão. Start consome a aprovação e reserva o laboratório na mesma transação. Worker revalida aprovação/ambiente ao reclamar o job; expiração na fila rejeita o job. Duração inclui espera na fila. Mudanças de versão de ambiente, testes ou regras invalidam revisão anterior. Campanhas não são editáveis na versão inicial.

Demo permite que um administrador solicite e aprove sua própria simulação, para instalação local mínima. Linux exige administrador ativo diferente do solicitante ativo e confirm_real_execution=true. Registro de binding, revisão de isolamento, preflight mTLS vigente e autorização administrativa do laboratório também são obrigatórios; worker revalida usuários/allowlist/identidade/configuração antes do efeito. Não há execução real habilitada por uma simples variável de ambiente.

O contrato offline da #90 exige administrador ativo diferente do solicitante,
confirmação explícita do hash do pacote e referência à sua validação oficial.
A janela máxima é de 15 minutos. O destino, a evidência e as contas são
revalidados antes de qualquer uso futuro da aprovação. [Revisão da regra Wazuh de laboratório](../operations/wazuh-rule-deployment.md).

## Contas, senhas e sessões — #24

Configurações separa **Minha conta** (todos os papéis) de **Usuários e permissões**
(somente administrador). Senha própria exige a senha atual, nova senha de12–128
caracteres e confirmação. Redefinição administrativa é destinada a outra conta;
o administrador usa a troca própria para si. Espaços na senha são significativos.
Argon2id mantém os parâmetros existentes. Nenhuma API retorna senha, hash de senha,
token, hash de sessão ou CSRF na listagem de contas/sessões.

`PATCH /users/{id}` recebe exatamente `role`, `active` e `confirm:true`.
Troca efetiva de papel/situação, troca/redefinição de senha e encerramento de sessões
invalidam todas as sessões da conta afetada. Reativar uma conta não restaura seus
tokens antigos. O último administrador ativo não pode ser desativado nem perder
esse papel. Um lock transacional PostgreSQL serializa manutenção/criação e login;
o ator e sua sessão são relidos depois do lock, impedindo que uma permissão lida
antes da espera autorize a manutenção. Operações já iniciadas antes da revogação
não são desfeitas; as próximas requisições verificam a sessão no banco.

`POST /auth/password` recebe `current_password`, `new_password`, `confirm:true`;
`POST /users/{id}/password` recebe somente `new_password`, `confirm:true`.
`GET /users/{id}/sessions` lista vencimento e indicação da sessão atual, e
`POST /users/{id}/sessions/revoke` exige `confirm:true` para encerrar todas.
Própria conta ou administrador acessam sessões; viewer/operator não administram
outras contas. Não há exclusão de usuário nem revogação individual de um token.
Mutações exigem CSRF/origem e limite compartilhado de30ações/hora por ator;
login/criação mantêm seus limites adicionais. Redis indisponível recusa a operação.
Auditoria registra ator, alvo, papéis/situação e contagem de sessões, sem segredos.

Aprovação/escopo/histórico não são reescritos. Start, aquisição da fila e guard do
worker revalidam solicitante ativo com papel operator/administrator e aprovador
ativo administrator, também no Demo manual. Linux mantém os controles adicionais
e separação de identidades. Revogação interrompe novas fases; cleanup permanece
obrigatório e pode concluir com segurança. A conclusão revalida as identidades
mesmo quando a alteração ocorre durante cleanup, sem substituir veredictos já
registrados. Agendamentos mantêm sua revalidação própria.

A UI apaga os campos secretos após tentativa/envio ou fechamento, não os coloca
no cache de consultas e informa falhas reais. HTTP401 limpa consultas e a identidade
em memória; a identidade também é consultada a cada30s e ao recuperar o foco.
Mudança própria de senha/papel/situação ou revogação própria retorna ao login.
A manutenção não implica implantação, alteração de contas humanas do Demo ou
autorização de operação Linux/Wazuh.

## Autenticação em duas etapas — #38

O primeiro mecanismo é senha e TOTP. O aplicativo autenticador gera códigos
offline e dispensa um provedor de identidade. O servidor usa PyOTP para o
[RFC 6238](https://www.rfc-editor.org/rfc/rfc6238.html) e Fernet do pacote
[cryptography](https://cryptography.io/en/latest/fernet/) para cifrar a chave
por conta. Códigos TOTP são suscetíveis a phishing em tempo real. Consulte
os [requisitos para autenticadores do NIST](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/)
para as propriedades de uso único e armazenamento de códigos de recuperação.

Para habilitar a opção, configure origem HTTPS exata, cookies Secure e o
segredo `MFA_ENCRYPTION_KEY` na API. Gere uma chave Fernet pelo mecanismo de
segredos do destino e guarde uma cópia em custódia separada do banco. Aplique
explicitamente a migração `9d38b286e5c1` e os grants de runtime antes de
subir a API. A migração cria uma tabela vazia e preserva contas e sessões
existentes. Cada conta ativa seu fator em **Minha conta**. Contas ainda
sem fator mantêm acesso por senha. A chave precisa permanecer disponível
enquanto houver contas cadastradas.

- A configuração verifica a senha atual e entrega uma chave para digitação
  manual no autenticador. O token de configuração é cifrado, vinculado à
  sessão e expira em dez minutos. A ativação exige um código do autenticador.
- O login só cria sessão após verificar ambos os fatores de uma conta
  cadastrada. Cada código de seis dígitos dura 30 segundos, com tolerância
  de um intervalo de relógio em cada direção. O lock de identidade e o último
  intervalo aceito impedem reutilização, inclusive sob concorrência.
  As tentativas usam os limites de login por IP e conta. A gestão do fator
  tem limite próprio por conta, além do limite de manutenção de identidade.
- A confirmação retorna dez códigos aleatórios de recuperação de 128 bits
  uma única vez. O banco guarda hashes. Senha e um código de recuperação
  válido permitem entrar e substituir o autenticador. Essa sessão revoga
  as anteriores e permite iniciar a substituição durante dez minutos, após
  revalidar a senha. Substituir o fator invalida todos os códigos antigos.
- Trocar a própria senha ou desativar o fator exige senha atual e código
  TOTP fresco. Também se exige esse código para substituir um autenticador
  fora de uma sessão de recuperação. Reset administrativo de senha preserva
  o fator e os limites de autorização. Ativar, substituir ou desativar o
  fator invalida todas as sessões antigas.

Se a conta perder todos os fatores e códigos, fica bloqueada. Falha do
limitador ou perda da chave de cifra recusa o fluxo. O downgrade da migração
é recusado enquanto houver fatores cadastrados. Uma restauração histórica
pode trazer fatores ou códigos antigos de volta. Mantenha a API em quarentena
até rever as contas e a chave de custódia e reconciliar a revogação com o
responsável pelo destino. A ativação por conta e o ensaio privado não
autorizam acesso externo nem fornecem resistência a phishing.

## Propriedade relacional — #125

A revisão Alembic `1f64a7d88c20` atribui os registros preexistentes ao
Workspace legado e copia os papéis das contas para associações locais.
A coluna obrigatória preserva os IDs, payloads, hashes e documentos congelados.
Chaves estrangeiras compostas exigem o mesmo workspace nos vínculos entre
laboratórios, ativos, campanhas, escopos persistidos nas execuções, aprovações,
trabalhos, evidências, regras e relatórios. As versões de regras e os ativos
também continuam sujeitos às restrições compostas de regra e laboratório.
A propriedade é imutável. Contas, sessões e catálogos oficiais de referência
permanecem compartilhados. Um downgrade é recusado com workspaces adicionais.

O provisionamento de outro workspace depende da autorização de API e worker
da #126. A migração é explícita e deve ser verificada em uma cópia antes de
qualquer implantação.


## Seleção e autorização de workspace — #126

`GET /api/v1/workspaces` lista as associações da conta autenticada. O cliente
envia o UUID selecionado em `X-Aegis-Workspace`. A API valida a associação no
banco a cada requisição. Sem cabeçalho, ela usa o Workspace legado se a conta
for membro. Uma associação ausente retorna HTTP 403. Um identificador privado
de outro workspace recebe o mesmo tratamento que um recurso inexistente.

O papel local determina as permissões de campanhas, evidências, Sigma,
metadados Atomic, agendamentos, relatórios e auditoria. Contas, sessões e o
catálogo oficial ATT&CK são serviços da instalação. O administrador da instalação
gerencia as contas, inclusive redefinição de senha. O administrador do workspace
adiciona contas existentes por nome e gerencia seus papéis locais, com proteção
do último administrador ativo. Em uma instalação só com o Workspace legado,
contas novas recebem a associação padrão. Depois que existe outro workspace,
associações de contas novas são explícitas. A revisão `5505fbabf21c` sincroniza
a associação legada existente quando o papel de conta muda. Associações de outros
workspaces preservam seu papel local.

As políticas PostgreSQL da revisão `f5326407bf8a` usam contexto local à
transação. API, exportações, agregações e snapshots somente leitura preservam
esse contexto, inclusive após devolução da conexão ao pool. A fila descobre
trabalhos em âmbito de instalação e fixa o workspace persistido antes de
validar aprovação, processar, recuperar ou gerar relatório. Os limites globais
de agendamentos e a sinalização de saúde do worker são da instalação. Aprovações
e agendamentos revalidam conta ativa e papel local antes de efeitos. A revogação
impede novas fases e a limpeza do original continua obrigatória.

Para habilitar outro workspace, aplique as migrações explicitamente, atualize
API e worker juntos e confira que ambos usam o papel restrito de runtime, com
RLS ativa. O provisionamento é host-only, com uma conta ativa existente, e
inicializa um laboratório sintético independente.

```sh
.venv/bin/python -m aegis.cli workspace-create --name "Equipe de validação" --administrator conta-existente
```

O catálogo de perfis de host e as operações reais ficam no Workspace legado e
dependem dos controles e autorizações já exigidos. O backup inclui os metadados
das políticas de workspace no inventário e recusa inventariar com um papel
filtrado pelo RLS. A reconciliação de clone mantém o workspace original das
etapas geradas. A revisão de recuperação é global somente na aplicação em
quarentena, com o token próprio e a conexão restrita em leitura.


## Interface de workspace — #127

O seletor mostra o workspace ativo e o papel local. A troca abre um novo
documento na visão geral, cancela requisições e downloads pendentes e limpa
o cache da aplicação anterior. Uma restauração pelo histórico do navegador
revalida a sessão e a associação antes de exibir dados. A tela de Configurações
permite a administradores do workspace adicionar, editar ou remover membros
com confirmação. Uma conta sem associação vê o estado de acesso no lugar dos
dados privados.

## Regressão sintética por CI/CD — #33

A integração fica desativada até o host configurar uma política para um único
repositório, referência, commit, campanha e execução Demo. Um operador ou
administrador ativo do workspace solicita a execução, e um administrador aprova
o hash do escopo pelo fluxo existente. O pedido assinado do pipeline pode
consumir essa aprovação uma vez, dentro da validade e do orçamento da execução.
O worker revalida a autorização ao reclamar a fila. Um operador mantém o
cancelamento pelo fluxo normal de execuções.

A credencial HMAC autentica somente pedidos `dispatch` e `status` da política.
O Check Run usa uma credencial de instalação GitHub App independente e uma
aprovação explícita do plano de publicação. Consulte o [contrato e a operação](../operations/github-ci-regression.md).
