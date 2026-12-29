# Frontend AEGIS

A revisão visual de 27/11/2026 usa os padrões do memory-os como referência,
adaptados ao produto e à stack existente. Não migra o backend FastAPI, a
autenticação por sessão, as rotas da API ou os contratos de evidência para o
modelo Django/JWT da Agenda. Não acrescenta dependências.

As referências consultadas foram `Padrao-Cloudflare-Front`, o blueprint
`Chinalink-ControlLinkers/fundacao/12-arquitetura-base`, as decisões de
Control-linkers e Forms-Contrato e o plano Arquitetura 2027. O padrão de deploy
Cloudflare não implica identidade visual obrigatória nem implantação deste app.

## Paleta e hierarquia

As dez cores fornecidas pelo usuário são os únicos valores de origem em
[style.css](../../apps/web/src/style.css). Tons intermediários usam `color-mix`
entre elas ou transparência; não introduzem novas cores de marca.

| Token | Cor | Uso |
| --- | --- | --- |
| Obsidian | `#0B1018` | Fundo, navegação e campos |
| Graphite | `#151D29` | Cards, painéis e modais |
| Steel Blue | `#263C59` | Bordas e elementos secundários |
| Frost Blue | `#789BC8` | Ação principal, links e foco |
| Silver | `#D5DFEB` | Texto principal e logotipo |
| Offensive Red | `#E05252` | Falhas e operações ofensivas |
| Defensive Blue | `#528BE8` | Execução/coleta e estados defensivos |
| Purple Operations | `#9B7BDF` | Validação, incerteza e identificação sintética |
| Detection Green | `#42BE85` | Detecção, conclusão e estados ativos confirmados |
| Warning Amber | `#D8AE54` | Aprovação pendente, alerta e observação sem alerta |

A direção visual segue a predominância escura solicitada (80/15/5 como
orientação de composição, sem alegar uma porcentagem de pixels medida).
Botões e navegação usam Frost, reservando as cores operacionais a indicadores
pequenos. A legenda e o texto acompanham as cores: verde em "Concluído" indica
conclusão, nunca infere o veredicto "Detectado".

Silver sobre Graphite tem contraste de aproximadamente 12,57:1 e Frost 5,91:1.
Offensive Red sobre Graphite tem 4,44:1, insuficiente para texto pequeno;
os badges de falha usam texto Silver e ponto vermelho. Os valores de origem
não foram alterados para simular uma paleta diferente. Isto não equivale a uma
certificação de acessibilidade de todas as superfícies históricas.

## Componentes e interação

- [App](../../apps/web/src/App.tsx) mantém sessão, roteamento e shell. Login,
  visão geral, marca e busca de páginas têm componentes próprios.
- React Query mantém estado de servidor; `useState` mantém formulários e estado
  local. Controles HTML nativos, modais `dialog` e ícones Lucide permanecem.
- A busca de páginas abre pelo botão ou `Ctrl K` / `Cmd K`, aceita termos sem
  acentos e abre o primeiro resultado com Enter. Escape fecha o modal.
- Em todas as larguras, o menu tem backdrop, fechamento explícito/Escape,
  contenção de foco e conteúdo de fundo inerte. Fecha também ao selecionar a
  página atual. O perfil permanece visível, com navegação rolável separadamente.
- "Pular para o conteúdo" e foco no conteúdo após navegação atendem teclado.
  Respeita a preferência existente por movimento reduzido.
- Login permite revelar/ocultar senha sem submeter o formulário. Uma visita
  inicial sem sessão não anuncia uma expiração; revogação de sessão conhecida
  continua anunciada, inclusive com várias respostas concorrentes.
- A visão geral preserva o recorte Demo e os denominadores da API. Erros de
  integração são exibidos, sem serem traduzidos em disponibilidade do worker.
  A distribuição inclui resultados de falha, sem alterar veredictos, e o gráfico
  de evolução oferece uma descrição textual dos valores.

## Verificação

Componentes, tipagem e build:

```sh
npm --prefix apps/web test
npm --prefix apps/web run lint
npm --prefix apps/web run format:check
npm --prefix apps/web run build
```

[workspace.test.tsx](../../apps/web/src/workspace.test.tsx) cobre os novos
comportamentos de acesso/busca/sessão e a apresentação honesta de erros e contagens.
[workspace-e2e.mjs](../../apps/web/workspace-e2e.mjs) verifica em Firefox o
teclado/foco, login, busca e as onze páginas principais a 1440, 768 e 390 pixels.
Recebe um JSON com `username`, `password`, `origin` por stdin, somente de uma
instância Demo descartável em loopback. Capturas ficam em `.local`, fora do Git.

O percurso integrado existente continua em [e2e.py](../../scripts/e2e.py), com
API, worker, PostgreSQL e Redis em schema próprio. Não executar contra o histórico
original para reproduzir uma revisão visual. Nenhum desses testes autoriza ou
comprova operação de laboratório Linux/Wazuh, SIEM real ou implantação permanente.

Rodada local de 27/11/2026: build/tipagem/formatação aprovados; 185 testes React e
21 testes de segurança do glob passaram. O E2E integrado existente passou com
5 runs/20 testes sintéticos, 5 exports PDF, 2 relatórios automáticos e zero erros
JavaScript. Após os ajustes finais de foco/sessão, o E2E de workspace passou nas
11 páginas e 3 larguras, incluindo busca, menu móvel e login. Estas são evidências
locais complementares, não uma declaração de aprovação da CI remota.

A prévia de revisão usa API e worker próprios em loopback18786, schema
descartável e Redis13; o Demo original em18780 não foi implantado ou migrado.
Quatro campanhas sintéticas e11testes concluídos foram criados pelos endpoints
normais, com aprovação e worker, sem fabricar resultados ou modificar históricos.
Credenciais e capturas permanecem somente em `.local/frontend-preview`.

## Materiais de vidro

A revisão Liquid Glass da [issue #156](https://github.com/Buraddomoon/AEGIS/issues/156)
reutiliza a composição e os componentes do ÆGIS. As dez cores da tabela
continuam sendo as cores de origem para fundos, estados, iluminação e sombras.

| Superfície | Material |
| --- | --- |
| Navegação | A topbar são duas cápsulas de vidro soltas, uma com menu e página atual, outra com ambiente, idioma e busca, sem fundo próprio. O conteúdo rola por trás e esmaece no topo. O menu fica fechado em todas as larguras e abre por cima da página, pelo botão ou puxando a borda esquerda. Escape, clique fora ou empurrar de volta fecham. |
| Conteúdo | Fundo e cards têm azul liso, sem degradê, separados por tom e linhas finas. No hover, a luz acompanha o ponteiro e a borda acende no lado próximo. Cards de métricas, testes e campanhas se elevam. |
| Controle | Botões e campos de uma linha são cápsulas; áreas de texto e cards têm raio de 18px, e blocos internos, de 14px. A ação principal usa azul saturado e as demais, azul neutro. Campos são mais escuros que os cards, com borda e foco visíveis. Selects, datas e checkboxes continuam nativos no HTML. `FieldPopover` desenha a lista e o calendário em vidro, com o mesmo teclado, e o toque mantém o seletor do sistema. |
| Sobreposição | Menu, diálogos, busca rápida, mensagens e a dica do gráfico usam vidro transparente azulado. A página atrás só escurece, para o desfoque aparecer através do vidro. O diálogo nativo mantém a contenção de foco e o comportamento de Escape. |

O vidro fica reservado ao que flutua sobre a página. A tela de login mantém seu
próprio material. Com transparência reduzida ou contraste aumentado no sistema,
as superfícies de vidro ficam opacas.
[console.css](../../apps/web/src/console.css) define os materiais do console e
[useDrawerDrag](../../apps/web/src/useDrawerDrag.ts) trata o arrasto do menu. O
puxador é um atalho para ponteiro; o botão da topbar atende o teclado.

[style.css](../../apps/web/src/style.css) define a paleta, o layout e os estados.
[palette.css](../../apps/web/src/palette.css) aplica cada cor da paleta ao seu papel no console.
[effects.css](../../apps/web/src/effects.css) concentra raios, densidades,
reflexos e sombras. O volume resulta de luz radial junto à borda superior,
degradê de preenchimento, bordas assimétricas e sombra interna. O contraste de
leitura das áreas densas tem prioridade sobre a transparência.

[SurfaceEffects](../../apps/web/src/SurfaceEffects.tsx) acompanha uma superfície
por vez com escuta delegada e no máximo uma atualização por frame. O reflexo
fica sob o conteúdo e o cursor não atualiza estado React. Dispositivos com
ponteiro impreciso ou movimento reduzido usam a luz estática. As células da
matriz têm destaque de hover por CSS, sem filtros individuais. Navegadores
sem desfoque usam os preenchimentos opacos de navegação e sobreposição.

O painel do login exibe ÆGIS, a frase “Automated Evaluation and Grading of
Infrastructure Security” e o diagrama de Simular, Observar e Validar, nessa
ordem. O cabeçalho contém o seletor de idioma. O card usa uma camada translúcida
Graphite sobre o próprio fundo da página. O desfoque suaviza o arco que passa
atrás do formulário. O reflexo responde ao ponteiro preciso e o brilho da
borda é recortado para preservar a leitura.
As órbitas e os elementos flutuantes são decorativos e ficam estáticos com
`prefers-reduced-motion`. As páginas operacionais usam transições de interação,
sem animações ambientais contínuas.

A curva azulada do login é desenhada em CSS. Com movimento permitido e WebGL
disponível, [LoginPlasma](../../apps/web/src/LoginPlasma.tsx) redesenha as mesmas
três faixas em um canvas e ondula a geometria ao longo do arco, mantendo
espessura, cor e brilho. A ondulação entra gradualmente. Sem WebGL, com
movimento reduzido ou em um dispositivo que não sustenta a taxa de quadros, a
curva CSS estática permanece. O canvas sai da página após a autenticação.

A evolução das detecções usa preenchimentos e pontos ativos baseados em Frost
Blue e Detection Green. A amostra do tooltip tem fundo denso e texto Silver.
A tabela com os dados do gráfico continua disponível por teclado.

## Validação inicial do Liquid Glass em 18/12/2026

A primeira prévia local usou `http://localhost:19458`. A revisão visual compara
`bb39393` com o build local da issue #156. As duas versões usaram o mesmo
banco Demo descartável, com duas execuções e oito testes sintéticos
produzidos pelo fluxo normal de campanha, aprovação e worker.

- Firefox 150 e Chromium 145 renderizaram as 12 páginas principais e a tela de
  detalhe de execução a 1440, 768 e 390 px. A inspeção incluiu login, foco da
  busca, menu móvel, rolagem interna da matriz, ausência de overflow no
  documento e movimento reduzido. O Firefox exercitou o reflexo por ponteiro
  fino. O Chromium headless expôs somente o perfil sem ponteiro fino.
- Em Firefox, os controles amostrados obtiveram 4,43:1 na borda do campo e
  pelo menos 5,57:1 no texto dos estados. Um perfil com desfoque indisponível
  exibiu o formulário sobre Graphite opaco. A visão ICS na matriz e na cobertura
  também foi inspecionada nas três larguras com os dados disponíveis no Demo.
- `npm --prefix apps/web test` passou com 199 testes React em 28 arquivos e
  21 verificações do glob. As rodadas concorrentes encontraram timeouts. A
  rodada final usou afinidade de quatro CPUs, com os mesmos testes, asserções
  e prazos. `npm --prefix apps/web run lint`, `npm --prefix apps/web run format:check`,
  `npm --prefix apps/web run build` e `git diff --check` passaram.
- O `workspace-e2e.mjs` passou no Firefox em 11 páginas e três larguras
  com zero erros JavaScript. O ambiente da prévia usa PostgreSQL e Redis
  próprios em loopback, com a API e o worker sob o papel runtime do projeto.
- O E2E integrado de `scripts/e2e.py` foi executado duas vezes no Firefox.
  As duas rodadas atingiram o limite global de 360 segundos. Ambas passaram
  por campanha, evidências, recomendações e exportações até o ciclo de
  agendamento. A primeira prosseguiu até a revisão Sigma. A suíte integral
  ficou sem aprovação. Os logs parciais estão em `.local/liquid-glass/e2e.log`
  e `.local/liquid-glass/e2e-accepted.log`.
- As capturas originais ficam em `.local/liquid-glass/before` e
  `.local/liquid-glass/after`. `.local/liquid-glass/comparativo.html` abre a
  comparação por página, navegador e largura. A galeria inclui login, visão
  geral, busca rápida, cobertura, matriz ATT&CK, execução e interface móvel.
- As alterações de estilo estão em `style.css` e `effects.css`. A interação
  visual do ponteiro está em `SurfaceEffects.tsx`. `App.tsx` e `Brand.tsx`
  ajustam os ícones. `lib.tsx` e `QuickNavigation.tsx` aplicam a variante
  visual de busca e impedem que o Enter acione novamente o botão restaurado.
  `TrendChart.tsx` atualiza a apresentação do gráfico. A galeria histórica
  é referenciada em [docs/images/README.md](../images/README.md).

## Consolidação do acesso

Uma resposta anônima repetida podia remover a consulta de identidade observada
pelo React Query; o POST de login era aceito, mas a tela permanecia no formulário.
O encerramento de sessão agora preserva essa consulta e limpa os dados privados;
o login aguarda sua conclusão e publica o usuário retornado pelo backend. Leituras
canceladas recebem `AbortSignal`. A regressão de resposta anônima repetida foi
reproduzida antes da correção e passou depois, junto aos186testes React e21checks
de segurança do glob. O teste aguarda a tentativa de leitura já prevista na
configuração do cliente, sem alterar a política de retry da aplicação.


## Prévia integrada da interface 1.0.0

A prévia atual roda em `http://localhost:19461/` com API, worker, PostgreSQL e
Redis próprios. O bundle servido na porta 19460 foi a base visual. O Demo
inclui uma execução sintética concluída para consultar cobertura, evidências
e relatórios.

O seletor usa English na primeira visita e pode trocar para Português, 中文
ou Русский na tela de login e no console. A preferência fica no navegador e
controla o atributo `lang`, a formatação de datas e números e as formas de
plural. Mensagens retornadas pela API, conteúdo importado e arquivos exportados
usam os dados de origem. A frase em inglês do painel é o nome expandido da
marca. Os catálogos passaram pela comparação automatizada de chaves e
parâmetros, com revisão manual dos textos principais.

A interface consulta as associações da conta, prioriza o workspace padrão e
usa a primeira associação disponível na ausência do padrão. Requisições
continuam enviando o identificador selecionado ao backend. Em bloqueios de
acesso ou mudança de associação, a interface cancela consultas e descarta
dados do contexto anterior antes de abrir outra página.

`workspace-e2e.mjs` verifica seleção e persistência de idioma, navegação
por teclado, contraste amostrado, login e páginas do console. A suíte de
isolamento usa o navegador e os endpoints existentes para verificar a conta
com acesso padrão, acesso somente à segunda associação e ausência de acesso.
Os resultados e capturas locais ficam em `.local/v1.1-preview/`.

A validação local registrou 213 testes de interface, 21 verificações do glob e
27 testes focados de backend, incluindo isolamento no Chromium e MFA. No
Chromium, o E2E completo concluiu cinco execuções Demo, 20 testes sintéticos,
cinco PDFs e dois relatórios automáticos, com zero erros JavaScript. O Firefox
chegou à revisão Sigma antes do limite de seis minutos do E2E completo. O
build, a tipagem, a formatação e a verificação de entrega passaram. A suíte
Python integral ficou parcial.
