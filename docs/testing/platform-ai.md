# Verificação da inteligência artificial da plataforma

Ambiente: branch `feat/platform-ai`, projeto GitHub `valwilisa2018-maker/vyron-academy`, Supabase isolado em `127.0.0.1:54321/54322`, projeto hospedado `rhenllhnssimxqgibgku`. Evidências de navegador foram registradas em 21/10/2026 e 24/10/2026; a verificação integral após correções da revisão foi concluída em 24/10/2026. Nenhum registro real de aluno foi usado nos testes.

## Reproduzir as verificações

Requer Node 24, dependências do `bun.lock`, Docker e Supabase CLI. Preserve o `minimumReleaseAge` do `bunfig.toml`. Os testes aceitam apenas Postgres em loopback. Não use variáveis hospedadas para preparar o ambiente de testes.

```powershell
npx --yes supabase@2.111.0 start
npx --yes supabase@2.111.0 status --output json | node scripts/prepare-ai-test-env.mjs
$localEnv = Get-Content -Raw .superpowers/sdd/2026-10-20-ai-foundation/local-env.json | ConvertFrom-Json
$env:VYRON_TEST_DATABASE_URL = $localEnv.DB_URL
# Somente na pilha local descartável, quando for necessário refazer o banco:
npx --yes supabase@2.111.0 db reset --local --no-seed --yes
node scripts/ai-db-local.mjs scripts/fixtures/ai-foundation.sql
npm test
npx --yes supabase@2.111.0 test db
node node_modules/typescript/bin/tsc --noEmit
npm run lint
npm run build
node scripts/verify-material-bundle.mjs
npm run build:vercel
```

Execute as suítes da aplicação e do banco em sequência: ambas usam a configuração compartilhada da pilha local. Encerre somente o servidor de desenvolvimento criado para o teste antes da regressão. O script de preparação grava as credenciais locais em diretório ignorado pelo Git e não as imprime. O TypeScript deve ser o instalado no projeto; `npx tsc` pode resolver um pacote antigo em cache.

Na verificação de 24/10, o perfil salvo da CLI produziu `Unsupported Config Type` na ponte Go. Foi necessário definir `SUPABASE_PROFILE=supabase` apenas no processo do comando e restaurar o valor anterior em seguida. O arquivo de perfil e o chaveiro não foram editados. Depois do reset, um 502 de Storage foi resolvido ao reiniciar somente o proxy `supabase_kong_rhenllhnssimxqgibgku`; as outras pilhas Docker não foram alteradas.

## Resultados

| Verificação | Evidência observada |
| --- | --- |
| Suíte de aplicação | 250/250 testes, 44 arquivos, sem integração ignorada com o banco configurado |
| Jornada integrada | 3/3: avaliação completa, isolamento por API, material malicioso/saída proibida |
| Banco/RLS | 222/222 verificações pgTAP, 18 arquivos |
| Tipagem | `node node_modules/typescript/bin/tsc --noEmit`, saída 0 |
| Build Node | `npm run build`, saída 0 |
| PDF no bundle | pacote autônomo e worker carregados; duas páginas e texto da segunda conferidos |
| Build Vercel | `npm run build:vercel`, saída 0; saída nativa em `.vercel/output` com handlers do Workflow |
| Migrações | replay integral local concluído, incluindo histórico hospedado já existente de salas, Brevo, notificações e LiveKit |
| ESLint | comando executado; continua com 6.452 erros de formatação preexistentes em 100 arquivos fora das alterações. A base `e0044fe` tinha 9.341 erros em 136 arquivos. Comparação de arquivo/regra/linha/coluna/mensagem encontrou **zero erros novos**. O lint global não está aprovado. Avisos de hooks/exportações também permanecem para revisão |

O replay incluiu o histórico hospedado preservado, quatro migrações de correção da revisão e a compatibilidade com o contrato hospedado atual. Após a reconexão, a suíte completa passou: 250/250 testes e 222/222 verificações SQL. A revisão independente e a única rodada de correções estão no [relatório final](../superpowers/reports/2026-10-24-ai-final-review.md). As adaptações ao histórico recém-consultado estão no [relatório de compatibilidade](../superpowers/reports/2026-10-24-hosted-compatibility.md). Não interpretar a aprovação dos protocolos controlados como geração paga em produção.

## Critérios de aceite e cobertura

| Critério | Testes e evidência |
| --- | --- |
| 1. Sessão, configuração e dados alheios | `ai-policy.integration`, `ai-config`, `assessment-privacy`, pgTAP |
| 2. Professor e atribuição atual | `ai-assessment-generation`, `ai-automation`, `ai-recovery` |
| 3. Credenciais privadas | Vault, DTOs sanitizados, testes de configuração/SQL e fronteira `.server.ts` |
| 4. Cadastro oficial | `ai-catalog`, `academy-pages`, jornada F1, catálogo/material reais |
| 5. Geração, fontes e revisão | geração estruturada, CAS, versões, `assessment-teacher` |
| 6. Gabarito ausente no aluno/API | privacidade, publicação, tentativa e integração completa |
| 7. Concorrência, prazo e cotas | `assessment-attempts`, `ai-usage`, `ai-recovery`, Workflow e cron reais |
| 8. Brancos e entrega repetida | fluxo do aluno, tentativas e idempotência da entrega |
| 9. Objetivas e discursivas | `assessment-grading`, falha de provedor e correção manual |
| 10. Liberação e reanálise | histórico imutável, resultado da nova sessão e integração completa |
| 11. Busca e fontes autorizadas | `ai-retrieval`, remoção/revogação e navegador F3 |
| 12. Contexto próprio e desconhecido | `ai-support-context`, conversa real e plano não registrado |
| 13. Chamado único e contexto selecionado | `support-tickets`, rollback injetado, protocolo e resposta no navegador |
| 14. Persistência e navegação | jobs/eventos, interrupção real do servidor, central F4 e recarga |
| 15. Revogação durante execução | tokens de concessão, bloqueio de chamada física e uso preservado |
| 16. Painéis e desconhecidos | administração da IA, central, regressão dos antigos números demonstrativos |
| 17. Celular/desktop/acessibilidade | jornadas e capturas em 390px/1440px; controles nativos rotulados |
| 18. Verificação completa e provedor real | testes/SQL/tipagem/build verificados; chamada real autorizada falhou por indisponibilidade, com uso desconhecido preservado e último saldo consultado zero. Geração real bem-sucedida permanece pendente |

## Jornadas e limites efetivamente observados

Relatórios detalhados: [fundação](../superpowers/reports/2026-10-21-ai-foundation.md), [avaliações](../superpowers/reports/2026-10-21-ai-assessments.md), [busca e atendimento](../superpowers/reports/2026-10-21-ai-support-search.md), [automações e recuperação](../superpowers/reports/2026-10-21-ai-automations.md).

Administrador, professor e aluno sintéticos usaram Auth, HTTP, banco, Storage e Workflow reais em loopback. As gerações bem-sucedidas usaram o SDK instalado com uma resposta de rede controlada e exclusiva do processo de teste. O teste de interrupção encerrou o processo próprio e acelerou somente a concessão e a reserva da tarefa sintética; a retomada gerou um único rascunho. Isso não comprova que um provedor pago respondeu.

Foram verificados envio com questão em branco, prazo com página fechada, falha de provedor, correção manual, nova sessão, reanálise sem alteração da nota liberada, matrícula suspensa, chamado repetido, navegação durante geração e aviso lido após recarregar. O seletor de arquivos do Chrome ficou bloqueado pela permissão de URLs locais da extensão; não houve redução dessa proteção. O upload do PDF foi confirmado pela API autenticada e exibido como pronto na interface.

## Preparação de publicação e rollback

O CLI confirmou o Vercel `prj_EQxySaVEfkzI4qH4ZerVYLnPow10`, equipe `team_P51tZgXPc87TyRXEa8o1W9Xc`, Node 24, e o Supabase `rhenllhnssimxqgibgku` saudável. Foram conferidos apenas os nomes de ambiente: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`. Segredos não entram no navegador; credenciais de provedor usam Vault ou referência de ambiente do backend. O OIDC local anterior expirou e não foi renovado apenas para tentar uma chamada sem crédito.

O conector Supabase ainda recusou permissão. A autenticação existente do CLI permitiu ler o histórico e exportar o esquema para auditoria privada. Seis migrações já hospedadas foram recuperadas sem alteração, evitando apagar ou reparar versões do projeto. Antes de publicar, conferir novamente o histórico remoto para detectar mudanças concorrentes; não usar reparo de histórico ou remoção de migrações como atalho. Nenhuma migração hospedada, merge, push ou implantação foi executada nesta entrega.

Em 24/10, uma tentativa de leitura remota pela CLI retornou 401. O usuário concluiu o login e a autenticação foi renovada com sucesso. O projeto `VYRON ACADEMY` foi confirmado `ACTIVE_HEALTHY` e seu histórico foi lido novamente. Seis migrações hospedadas adicionais foram recuperadas integralmente, incluindo assinaturas, atualização do catálogo, interrupção de novos testes gratuitos e exercícios antigos exclusivos do administrador. O replay e os testes locais incluem esse histórico. A nova migração de compatibilidade permanece local; a publicação ainda não foi executada. Na última conferência do GitHub, `origin/main` continuava em `e0044fe`.

O índice usa pgvector e o material um bucket privado; Vault, RLS e execução durável foram verificados localmente. A disponibilidade do provedor/modelo e do executor nativo deve ser confirmada no ambiente a publicar, com limite pequeno e consentido. Manter a IA desativada até uma conexão real bem-sucedida e limites positivos. Não comprar créditos ou modificar cobrança automaticamente.

Rollback operacional: desligar a IA e as automações na configuração administrativa. Essa ação impede novas chamadas e a confirmação de resultados cuja autorização foi revogada; preserva provas publicadas, respostas, notas liberadas, histórico, arquivos e políticas de proteção. Não apagar tabelas ou reescrever histórico Git. Reverter código, se necessário, por um novo commit e uma implantação anterior compatível com as migrações aditivas.

## Conferência final do painel

Em nova sessão real de Auth local, o painel exibiu 17 cursos e 27 aulas publicadas, conferidos com consultas de contagem da API. Faturamento e presença ficaram explicitamente não registrados. O layout passou em 1440px (documento 1440) e 390px (documento 375, lateral oculta e navegação móvel). A restrição existente de um único administrador foi preservada: a função administrativa passou temporariamente entre duas contas sintéticas locais e foi restaurada à fixture canônica ao terminar. Não houve mudança de permissão hospedada.

![Painel com registros reais](../superpowers/reports/assets/2026-10-22-admin-overview.jpg)

O build nativo local foi gerado em Windows para verificar empacotamento e rotas. A publicação deve reconstruir no ambiente Vercel de destino; não enviar como pré-compilado um bundle com dependências nativas de outra arquitetura.

As decisões completas do executor estão no [registro de decisões](platform-ai-decisions.md).
