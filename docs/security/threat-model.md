# Modelo de ameaças do MVP

Ativos: senhas/sessões, aprovações, identidade do laboratório, integridade de eventos/resultados, disponibilidade da fila e segredos de conectores. Fronteiras: browser/API, API/banco, worker/adaptador, Indexer externo e importação YAML.

| Ameaça | Controle implementado | Limite residual |
|---|---|---|
| Sequestro/força bruta de sessão | Token opaco aleatório por hash, expiração, Argon2id, limites Redis e cookie HttpOnly/SameSite. Contas cadastradas em HTTPS exigem senha e TOTP ou código de recuperação de uso único | TOTP não resiste a phishing em tempo real. HTTP é somente loopback |
| Reutilização de fator ou abuso da recuperação | Cifra autenticada da chave TOTP, códigos de recuperação por hash, consumo transacional, configuração presa à sessão e revogação de sessões e códigos antigos | Comprometimento da API ou de sua chave de cifra requer resposta do operador. Restore histórico exige revisão de revogação antes de liberar acesso |
| CSRF/escalada de privilégio | header login não simples, origem exata, CSRF vinculado à sessão, RBAC backend | Workspace único, sem tenant/ABAC |
| Host e encaminhamento forjados | O perfil TLS em loopback exige SNI e autoridade fixos, remove cabeçalhos de encaminhamento e desabilita sua interpretação no Uvicorn. Cookies Secure e HSTS no host TLS | A API vê o proxy como um único cliente para o limite por IP. A fronteira do destino externo ainda exige revisão |
| Execução arbitrária | API não aceita comandos; padrão Demo, Linux opt-in admite somente programa fixo revisado | Não é sandbox para código arbitrário; novos testes exigem revisão/escopo |
| SSRF/rebinding | destino somente ambiente administrativo, HTTPS, IP fixado, SNI/Host preservados, sem redirect/proxy ambiente | Wazuh validado somente no laboratório4.14.9; não generalizar para outros ambientes |
| Falso positivo de correlação | identidade completa, marcador, comportamento, regra e janela; indisponibilidade explícita | Instrumentação real precisa transportar marcadores confiáveis |
| Eventos adulterados | payload original/hash, role runtime append-only para evidências/auditoria | Dono/superuser do banco ainda pode alterar dados; sem assinatura externa |
| YAML hostil | 64 KiB, limite de eventos, SafeLoader, proibição de aliases/âncoras, pySigma | Importação não comprova semântica ou implantação |
| Corrida/duplicação | constraints, locks, claim SKIP LOCKED, fence de entrega, uso único de aprovação | Throughput não foi benchmarkado |
| Worker morto/cleanup falho | deadline, heartbeat, recuperação sintética sem replay; Linux tem supervisor/lease/diário e reserva retida na ambiguidade | Kernel compartilhado; rotação PKI/binding e recuperação manual continuam limitadas |
| Vazamento da configuração local | Criação0600, owner/tipo/nlink/limite/lock conferidos; recusa de links e segredos vazios/exemplos | Usuário/root do host pode ler; acesso ao daemon Docker deve ser protegido |
| Perda/adulteração do backup | age/X25519 host-only, chave separada, autenticação integral/hash esperado, restore offline verificado | Chave/cópia ainda locais, sem assinatura do remetente; originais em claro e sem RPO/RTO |

Não há shell, montagem de Docker socket, payloads ofensivos ou execução de Atomic. Segredos via ambiente, sem persistência em auditoria. Pacotes são travados com hashes; CI identifica novos avisos. O aviso DiskCache herdado é analisado em `dependency-advisories.json`, com teste do caminho de execução; ativar cache/plugins invalida a análise.

O [perfil TLS](../operations/deployment-tls.md) documenta a fronteira local e as verificações do destino antes de exposição externa, incluindo limites, rotação de segredos, privilégios da migração, restauração e revisão independente.

Revisão de16/11/2026, escopo Demo: [controles,181testes, auditoria e achados](../evidence/release-2026-11-16/SECURITY.md).
A API do GitHub informou visibilidade pública, divergente da política local de
repositório privado; nenhuma mudança de visibilidade foi feita. A revisão não
atesta privacidade, ausência de segredos em todo o histórico ou prontidão enterprise.

A [assistência opcional](investigation-assistance.md) usa um provedor local
opt-in para execuções sintéticas concluídas. A prévia trata o retorno como
dado não confiável e a gravação Sigma exige revisão e confirmação humanas.
A integração externa depende de escolha e autorização específicas.
