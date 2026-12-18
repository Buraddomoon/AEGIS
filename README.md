# ÆGIS

**Purple Team Automation & Detection Validation Platform**

Se um comportamento de ataque acontecesse no laboratório, os controles conseguiriam
observá-lo, detectá-lo e demonstrar essa detecção com evidências?

O ÆGIS automatiza esse ciclo: campanha → aprovação de escopo → simulação controlada
→ coleta → correlação → evidências → comparação. O resultado preserva versões,
identificadores e limites da análise, para que outra pessoa consiga verificá-lo.

**Versão do código: 0.2.0.** Demo persistente e funcional; Linux restrito a um
marcador benigno; pipeline Wazuh validado em ensaios próprios encerrados, com um
segundo conector Elastic Security read-only já no código. O
GitHub informa visibilidade **pública** em 17/11/2026, divergente da política
privada registrada em AGENTS.md; esta entrega não alterou visibilidade.
[Achado e limites da revisão](docs/evidence/release-2026-11-16/SECURITY.md).
Não é SIEM, EDR ou shell remoto.

Para contribuir, siga o [CONTRIBUTING.md](CONTRIBUTING.md): uma issue por entrega,
uma branch saindo de `main` e um pull request revisado pelo dono. A issue fixada
no topo da [lista de issues](https://github.com/Buraddomoon/AEGIS/issues) é o mapa
do projeto; o [guia de sessão](docs/development/session-workflow.md) orienta sessões
independentes.

![Dashboard real do Demo, com dados sintéticos identificados](docs/images/overview.png)

## Executar localmente

Use Linux x86_64, Docker Engine em execução com Compose, Make, Git e Python 3.13.
O primeiro build precisa de internet. O Python do host gera a configuração
local. O build do frontend usa Node dentro do Docker.

Antes de subir o Demo, confira se já existe um servidor na porta `18780`.

```bash
curl -fsS http://localhost:18780/api/v1/health/ready
```

Se a resposta mostrar `"status":"ready"`, abra **http://localhost:18780** e use
sua conta existente. Se a porta estiver ocupada ou você quiser atualizar essa
instalação, siga o [guia do Demo local](docs/operations/deployment.md#demo-local-existente).

Em uma instalação nova, com a porta livre, execute o seguinte.

```bash
git clone https://github.com/Buraddomoon/AEGIS.git aegis
cd aegis
make up
```

`make up` gera o `.env` privado, constrói a aplicação, aplica migrações, faz
seed e inicia API, worker, PostgreSQL e Redis. O gerador cria segredos próprios
para a instalação e reaproveita uma configuração válida.

```bash
curl -fsS --retry 10 --retry-connrefused --retry-delay 2 --max-time 5 \
  http://localhost:18780/api/v1/health/ready
```

Quando a API retornar `"status":"ready"`, rode `make bootstrap` para criar sua
conta administrativa. Entre com essa conta em **http://localhost:18780**.
Se a API continuar indisponível, [consulte o estado e os logs](docs/operations/deployment.md#demo-local-existente).

Sem Make, use `python3 scripts/init_env.py` e `docker compose up -d --build`.
Depois da checagem de prontidão, use
`docker compose run --rm migrate python -m aegis.cli bootstrap`.

Para parar a instalação padrão, use `docker compose stop` no checkout que
a iniciou. O comando preserva os contêineres e o volume para a próxima
[partida do Demo](docs/operations/deployment.md#demo-local-existente).
Para editar o frontend com recarga automática, siga o
[guia de desenvolvimento](docs/development/setup.md).

## Demonstração em sete passos

1. Entre com a conta administrativa criada no bootstrap.
2. Em **Campanhas**, crie uma campanha com Demo Lab e os quatro testes.
3. Solicite execução e revise o escopo, a versão do ambiente e o hash.
4. Aprove e confirme o início. Cada aprovação permite uma única execução.
5. Abra os resultados e inspecione eventos, evidências, justificativas e hashes.
6. Em **Cobertura de detecção**, aplique os filtros e exporte PDF, HTML ou JSON.
7. Repita com nova aprovação e compare as duas execuções.

| Teste Demo | Resultado esperado, sintético | Evidência/interpretação |
|---|---|---|
| Shell Unix benigno | DETECTED | Alerta esperado correlacionado ao teste |
| PowerShell benigno | OBSERVED_NOT_ALERTED | Telemetria confirmada, sem alerta correspondente |
| Descoberta de processos | NO_TELEMETRY | Execução confirmada, telemetria insuficiente |
| Marcador temporário | INCONCLUSIVE | Consulta demonstrativamente indisponível |

Os quatro cenários usam adaptadores Demo e persistem dados reais da aplicação,
sempre `synthetic=true`. Nenhum comando PowerShell ou comportamento ofensivo é
executado nesse modo. **1 detectado / 3 testes válidos = 33,3% neste escopo
sintético**; o inconclusivo fica fora do denominador. Esse número não mede a
segurança de uma organização. Repetir o mesmo escopo não inventa melhoria.

![Resultados reais da aplicação para uma campanha sintética](docs/images/execution.png)

Em **Configurações → Idioma e datas**, a interface mantém português do Brasil e
permite escolher o fuso de exibição neste navegador. O padrão acompanha o fuso do
navegador. Campos de filtro que recebem data e hora local continuam interpretando
a entrada no fuso do navegador. A preferência afeta somente a apresentação na
interface e os relatórios e exportações mantêm seus formatos originais.

## Funcionalidades e limites de validação

| Área | Implementado | Limite |
|---|---|---|
| Identidade | Argon2id, sessões opacas, CSRF, RBAC, rate limit, MFA TOTP | Workspace único; MFA exige HTTPS/secure cookies; sem SSO |
| Campanhas | Escopo/hash imutáveis, aprovação, fila PostgreSQL, cancelamento, timeout, cleanup | Linux exige revisão separada; nenhum comando arbitrário |
| ATT&CK | Enterprise 20.0 (706 técnicas/subtécnicas no snapshot inicial) e ATT&CK for ICS em snapshot isolado; matriz, busca, proveniência e publicação controlada | Catalogado não significa testado; ICS com catálogo/cobertura separados; publicação completa inclui retiradas |
| Evidências | Eventos originais, correlação por identidade/marcador/tempo/regra, hashes e histórico | Ausência de alerta não comprova ausência de telemetria |
| Cobertura | Modo/período/release/legado, comparação e PDF/HTML/JSON com denominadores | Contexto incompleto bloqueia equivalência; delta não comprova causalidade |
| Relatórios PDF | Execução, recorte e comparação; resumo e apêndice completo; avisos em todas as páginas | Exportação limitada, sem truncamento; sem PDF/A ou assinatura digital |
| Sigma | Parsing pySigma, versões, vínculos revisados, análise estática, preparação e prévia restrita de campos | Conversão/implantação bloqueadas sem backend/pipeline compatíveis |
| Agendamentos | Grants delimitados, limite de ocorrências, pausa/revogação e auditoria | Somente Demo; mínimo 60 s, até 100 horários e 90 dias por plano |
| Relatórios automáticos | Snapshot inicial e comparação por autorização, fila durável e exportação JSON/HTML/PDF | Somente novas ocorrências Demo; sem backfill; pronto não significa detecção |
| Linux | Runner mTLS, programa fixo, supervisão, lease, diário/fencing, campanha integrada e diagnóstico histórico dos volumes | Um marcador de 43 bytes; rotação/binding demonstrados em12/11 e encerrados; nova operação exige autorização específica |
| Wazuh | Indexer somente leitura, TLS, binding agente/regra, paginação e coleta correlacionada | Ensaios próprios encerrados em22/10 e16/11, Wazuh4.14.9/regra100200; sem Windows/archives/outras regras |
| Elastic Security | Conector Indexer read-only (autogerenciado Basic 9.4), perfil fixado por hash, TLS/IP verificados, PIT/paginação e coleta correlacionada; reusa os contratos do domínio | Validado por fixtures e loopback TLS; consulta nativa depende de ambiente/autorização específicos; sem Windows/outras regras |
| Windows | Runner de uma implantação Windows revisada por host, marcador benigno único, sob os mesmos gates de campanha | Uma implantação e um marcador; nova operação exige autorização específica |
| Caldera | Adapter restrito de diagnóstico/health com allowlist | Execução e evidências desconectadas até binding verificado; não executa nem coleta |
| CI/CD GitHub | Evento GitHub Actions revisado ligado à aprovação Demo e ao worker; prévia host-only e publicação de check separadamente autorizada | Um evento revisado por execução; somente Demo sintético |
| Assistência de investigação | Prévia advisory local a partir da evidência sintética do workspace | Somente Demo; não inventa evidência nem decide de forma autônoma |
| Recuperação | Backup consistente, restore offline, quarentena, reconciliação e novo ciclo Demo em clone | Sem cutover, recuperação entre hosts ou RPO/RTO garantidos |
| Cópia cifrada | age/X25519 opcional host-only, chave separada, restore verificado e plano de retenção | Sem upload/expurgo; originais permanecem em claro; custódia ainda local |

![Filtros e exportações reais de cobertura no Demo E2E](docs/images/coverage.png)

![PDF real do E2E: quatro simulações sintéticas, uma detecção em três testes válidos e um inconclusivo excluído da taxa](docs/images/report-pdf.png)

[Relatórios PDF: uso, integridade e limites](docs/operations/pdf-reports.md).

[Relatórios automáticos: operação, par de comparação e estados](docs/operations/scheduled-reports.md).
[Captura real dos snapshots automáticos no Demo](docs/images/scheduled-reports.png).

A prévia fica em **Regras → Preparação de conversão → Gerar prévia de campos**.
[Subconjunto suportado e limites](docs/integrations/sigma.md#prévia-de-transformação-de-campos).

[Galeria de capturas reais e sua origem](docs/images/README.md) ·
[Critérios de aceitação](docs/product/acceptance-criteria.md) ·
[Roadmap](docs/product/roadmap.md)

## Ensaios reais já encerrados

O Linux próprio validou um marcador de 43 bytes, cleanup e idempotência; o recibo
sem SIEM foi classificado **INCONCLUSIVE**, sem inventar alerta.
[Campanha após renovação em12/11](labs/linux/CAMPAIGN-VERIFIED-2026-11-12.md) ·
[Rotação e vínculo delimitados já verificados](docs/development/activation-checkpoint.md).

Em 2026-10-22, uma campanha separada percorreu marcador → observador passivo →
agente 001 → manager/regra 100200 → Filebeat TLS → Indexer → correlação → relatório:
**COMPLETED / DETECTED / CLEANED, synthetic=false**. Foram avaliados **um teste e
zero técnicas ATT&CK**. A regra confirma a instrumentação desse marcador; não
comprova eficácia de EDR ou proteção empresarial.
[Alerta original e encerramento histórico](docs/evidence/wazuh-2026-10-22/README.md).

Em16/11, o fluxo com confiança/rede atuais foi validado por outra campanha única:
**COMPLETED / DETECTED / CLEANED**, também43bytes/regra100200/zero técnicas ATT&CK.
[Campanha e alerta original](docs/evidence/wazuh-cycle-2026-11-16/CAMPAIGN.md) ·
[UI/JSON/HTML/PDF da mesma run](docs/evidence/wazuh-cycle-2026-11-16/UI-EXPORTS.md).
Ambos os ensaios têm autorizações consumidas; não generalizar eficácia SIEM/EDR.

As autorizações foram consumidas: containers/redes encerrados, laboratórios
revogados, contas temporárias desativadas e volumes/journals preservados. Os dados
reais não foram inseridos no Demo. Um novo ensaio exige escopo e autorização
específicos; `make up`, testes e CI não iniciam esses laboratórios.

## Base demonstrável verificada

A entrega [#12](https://github.com/Buraddomoon/AEGIS/issues/12) revisou controles
e dependências, reproduziu instalação Demo com configuração/volume novos e
validou Firefox contra essa imagem. Cada percurso passou com 5 runs/20 testes
sintéticos/2 snapshots/4 PDFs e zero erros JavaScript; recursos temporários removidos,
Demo existente preservado. A CI da fonte executável passou com 3435 Python/9 skips
e 91 React; os commits desta consolidação só alteram Markdown.
[Provas, limites e distinção de imagens](docs/development/release-checkpoint.md).

## Arquitetura

```mermaid
flowchart LR
  Browser[React / TypeScript] --> API[FastAPI / RBAC / CSRF]
  API --> DB[(PostgreSQL: dados e fila)]
  API --> Redis[(Redis: limites e heartbeat)]
  Worker[Worker e dispatcher Demo] --> DB
  Worker --> Demo[ExecutionAdapter Demo]
  Worker --> Linux[ExecutionAdapter Linux / mTLS]
  Linux --> Receipts[Recibo e cleanup]
  Receipts --> DB
  Demo --> Telemetry[TelemetryProvider Demo]
  Worker --> SIEM[Coleta SIEM aprovada: Wazuh / Elastic]
  Telemetry --> Validate[Correlação e validação]
  SIEM --> Validate
  Validate --> Evidence[Evidências / resultados / relatórios]
  Evidence --> DB
```

Monólito modular com worker independente. PostgreSQL guarda a fila transacional
(`FOR UPDATE SKIP LOCKED`); Redis atende rate limit e heartbeat, sem serializar
jobs. API/worker usam papel SQL sem privilégios administrativos; auditoria,
evidências e versões preservam histórico append-only. Integrações seguem contratos
independentes do SIEM. Ferramentas de backup operam apenas no host.
[Arquitetura](docs/architecture/overview.md) · [ADRs](docs/architecture/decisions) ·
[API/OpenAPI](docs/api/overview.md).

Python 3.13, FastAPI, Pydantic 2, SQLAlchemy 2, Alembic, psycopg 3, PostgreSQL 17,
Redis 8; React, TypeScript, Vite, Tailwind 4, TanStack Query, Recharts e Lucide.
Versões/hashes estão nos locks. [Licenças e dados de terceiros](THIRD_PARTY_NOTICES.md).

## Desenvolvimento e verificações

Prepare o banco de desenvolvimento pelo [guia de desenvolvimento](docs/development/setup.md).
Os checks usam Python 3.13 e Node 24/npm. O E2E usa Firefox. Os locks Python
são específicos a CPython 3.13 em Linux x86_64.

```bash
make test                  # domínio, PostgreSQL e React
make lint
make build
make audit
make e2e                   # navegador/API/worker reais; schema descartável
make release-check         # versões, links locais, cabeçalhos PNG e padrões de segredos
```

Execute em sequência as suítes que compartilham o Redis DB 15. O E2E usa schema
e credenciais temporários e produz as capturas do Demo.

CI principal valida lint/tipos, PostgreSQL/React, build e auditoria, com cache e
cancelamento de runs redundantes. Uma revisão de fonte separada confere mudanças
de documentação sem instalar dependências nem bancos. `release-check` lê o índice
Git; não substitui testes, auditoria, revisão humana ou ensaio de instalação.
[Evidências de entrega](docs/operations/release.md) · [Testes](docs/development/testing.md).

## Operação e limitações

- Padrão local HTTP/loopback. Exposição externa requer TLS, cookies Secure e revisão
  de proxy, segredos e operação. Sem isolamento multi-tenant ou recuperação de senha na UI.
- DiskCache transitivo do pySigma tem advisory revisado e ainda visível. O caminho
  de parsing utilizado não carrega o cache; não alegamos zero vulnerabilidades.
  [Revisão e premissa testada](docs/security/dependency-advisories.json).
- Sigma sem backend/pipeline compatível permanece bloqueado; Atomic importa somente
  metadados. Elastic Security read-only é o segundo conector defensivo; Windows,
  Caldera, CI/CD GitHub e a assistência de investigação existem em escopo
  restrito/Demo (ver a tabela acima). Execução real de Caldera, outros SIEMs/EDRs,
  SSO e IA autônoma permanecem roadmap.
- Backup não recupera automaticamente configuração, segredos, imagens ou journals
  dos laboratórios. Chave/ciphertext no mesmo computador não protegem contra perda
  do host. Destino externo foi adiado; nenhuma cópia foi enviada.
  [Backup/restore](docs/operations/backup-recovery.md) ·
  [Criptografia e custódia](docs/operations/encrypted-backups.md).
- Sem garantia de desempenho, alta disponibilidade ou maturidade enterprise-ready.
  [Aceite e ponto de retomada](docs/development/release-checkpoint.md) distingue
  fonte/CI, instalação testada e Demo anterior ainda ativo.

## Uso autorizado e licença

Use apenas em ambientes previamente autorizados. Sem shell remoto, evasão,
persistência maliciosa, roubo de credenciais ou exfiltração. Nenhuma infraestrutura
empresarial ou alvo externo foi utilizado nos ensaios.

Código sob [MIT](LICENSE); dados MITRE e dependências mantêm suas próprias licenças.
Licença e visibilidade são decisões independentes; veja a observação acima. [Contribuição](CONTRIBUTING.md) ·
[Política de segurança](SECURITY.md) · [Regras para agentes](AGENTS.md).
