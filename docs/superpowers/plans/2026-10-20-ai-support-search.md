# F3 — Busca semântica e suporte contextual Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Oferecer busca por significado, recomendações fundamentadas e assistência contextual com encaminhamento humano persistido.

**Architecture:** Indexar apenas fontes oficiais versionadas e aplicar autorização à recuperação. O assistente usa um catálogo fechado de ferramentas e contexto próprio; conversas, resultados e chamados persistem no Supabase. Os modelos são executados pelo serviço central e pelas cotas de F1.

**Tech Stack:** AI SDK 7, Vercel Workflow, Supabase Storage privado/Vault/Postgres com pgvector, TanStack Start, React, Vitest/Testing Library e pgTAP.

**Spec:** [Especificação aprovada](../specs/2026-10-20-platform-ai-design.md), seções 6–7, 10–13 e 17. Executar nesta branch após [F1](2026-10-20-ai-foundation.md) e [F2](2026-10-20-ai-assessments.md); recomendações de desempenho consomem somente o contrato de resultados liberados de F2.

## Global Constraints

- Materiais em Storage privado; limites de 20 MiB e 200 páginas por arquivo.
- PDFs sem texto útil pedem complementação; não são anunciados como indexados.
- Trocar de modelo cria um novo índice e só o ativa quando a reindexação terminar; vetores incompatíveis não são misturados.
- Nenhuma ferramenta recebe do modelo a identidade do usuário atendido; não existe SQL genérico ou busca de URLs arbitrárias.
- O assistente só vê resultados liberados e não pode contornar configurações de revisão de gabarito.
- Sem dado confiável, informar insuficiência e oferecer encaminhamento; o protocolo só aparece após persistência confirmada.
- Preservar os componentes compartilhados, a navegação móvel e os adaptadores de provedor/cotas de F1.

## Review Focus

1. PDF protegido, vazio, corrompido ou acima do limite: F3.1 conserva arquivo/erro e solicita complementação sem inventar conteúdo.
2. Matrícula revogada depois da indexação: F3.2 filtra no momento da busca e antes da entrega.
3. Troca de modelo com dimensão diferente ou indexação parcial: F3.2 mantém o índice anterior autorizado até a nova versão completa.
4. Duas abas enviando mensagens e callbacks repetidos: F3.4 mantém ordem por mensagem e uma resposta por operação.
5. Encaminhamento repetido com conversa alheia ou contexto proibido: F3.5 nega acesso e não cria chamado duplicado.

## File Structure e contratos

| Arquivos | Responsabilidade |
| --- | --- |
| `src/lib/ai/materials.server.ts`, `retrieval.server.ts` | Extração, indexação e recuperação autorizada |
| `src/lib/ai/tools.server.ts`, `support-context.server.ts`, `recommendations.server.ts` | Ferramentas e fatos de domínio |
| `src/lib/support/contracts.ts`, `conversation.server.ts`, `tickets.server.ts`, `help.server.ts` | Conversas, chamados e base oficial |
| `src/lib/ai/support.server.ts`, `src/lib/support.functions.ts` | Geração de resposta e fronteira autenticada |
| `src/components/vyron/ai/AiSearchPage.tsx`, `PlatformAssistant.tsx`, `SupportTickets.tsx`, `AiKnowledgePanel.tsx` | Jornadas de busca, assistência e atendimento |

Os contratos adicionais são definidos pela tarefa que os produz: `SourceChunk` identifica aula/material/versão/página e texto; `SearchHit` contém lessonId/courseId/title/reason/sourceIds/url interna; `Recommendation` acrescenta o sinal real usado; `SupportConversation` e `SupportMessage` identificam conta, sequência, referências e mensagem respondida; `SupportTicket` contém protocolo, estado, conversa, assunto, resumo e snapshot autorizado. Nenhum desses tipos inclui credencial ou gabarito privado.

### F3.1 — Extração e proveniência de materiais

**Files:** criar `src/lib/ai/materials.server.ts`, `src/test/ai-materials.test.ts`, `src/test/fixtures/ai-support.ts`, `supabase/tests/database/ai_materials.test.sql`; ampliar `academy/contracts.ts`, `ai/contracts.ts`, registro de handlers e `package.json`/`bun.lock`. Migração: `ai_material_sources`.

**Interfaces:** produzir `requestMaterialExtraction(ctx, materialId: string): Promise<AiJob>`, `extractMaterial(job: AuthorizedAiJob): Promise<{ resultRef: string }>`, `getLessonSources(ctx, scope: AiScope): Promise<SourceChunk[]>`. `SourceChunk` estende a forma `GenerationSource` de F2, com os mesmos campos `id`, `lessonId`, `lessonVersion`, `materialId: string | null`, `page: number | null`, `text` e `contentHash`; os chunks indexados preservam a referência da fonte original.

- [ ] Criar testes de texto, PDF textual, PDF sem texto/protegido/corrompido, tamanho `20 * 1024 * 1024 + 1` e 201 páginas. Asserções: excedente é rejeitado antes da extração; página textual mantém página/fonte; material sem texto recebe `needs_content`, não `ready`; conta sem matrícula não obtém URL assinada.
- [ ] Rodar `npm test -- src/test/ai-materials.test.ts` e confirmar falha. Implementar bucket privado, upload assinado autorizado, validação de tipo/tamanho e extração limitada. Adicionar `pdfjs-dist` com versão exata compatível com Node 24, escolhida pelo Bun com o prazo mínimo de publicação; conferir a API da versão instalada.
- [ ] Persistir texto por página, hashes e estado `pending/processing/ready/needs_content/failed`. Texto digitado e transcrição também geram fontes versionadas. Arquivo com conteúdo alterado cria outra versão; não aceitar URL externa escolhida pelo modelo nem considerar o nome do arquivo como conteúdo pedagógico.
- [ ] Passar testes, Storage/RLS e tipagem; verificar que a geração de F2 usa os novos textos sem mudar seus contratos. Commit: `feat: extract authorized learning materials with source provenance`.

### F3.2 — Embeddings, busca semântica e troca de índice

**Files:** criar `src/lib/ai/retrieval.server.ts`, `src/test/ai-retrieval.test.ts`, `supabase/tests/database/ai_retrieval.test.sql`; ampliar registro de jobs, `providers.server.ts`, `usage.server.ts`, `ai.functions.ts` e tipos gerados. Migração: `ai_semantic_search`.

**Interfaces:** produzir `requestContentIndex(ctx, input: { courseId: string; embeddingConfigVersion: number }): Promise<AiJob>`, `indexAuthorizedContent(job: AuthorizedAiJob): Promise<{ resultRef: string }>`, `searchLessons(ctx, input: { query: string; courseId?: string; limit: number }): Promise<SearchHit[]>`, `getAuthorizedSources(ctx, sourceIds: string[]): Promise<SourceChunk[]>` e `embedWithUsage(ctx, input: { requestId: string; operation: AiOperation; scope: AiScope; configVersion: number; texts: string[] }): Promise<{ vectors: number[][]; modelId: string; dimension: number }>`. O wrapper usa as reservas/adaptadores de F1 e registra cada chamada efetiva.

- [ ] Criar um corpus controlado com aula de fluxo de caixa e buscar uma paráfrase sem termos idênticos usando um embedder de teste. Asserções: retorna a aula correspondente; não retorna curso B; revogar matrícula/despublicar aula elimina o resultado imediatamente; dimensão divergente impede ativação do índice parcial.
- [ ] Rodar `npm test -- src/test/ai-retrieval.test.ts` e confirmar falha. Criar pgvector, `ai_content_indexes` e `ai_content_chunks`, com dimensão/modelo por índice e ativação atômica. Inicialmente usar distância cosseno exata, `vector` sem dimensão fixa, vínculo composto que valide a dimensão contra o índice e B-tree por indexId/lessonId; uma CTE materializada filtra as fontes autorizadas do índice antes da distância. Assim, trocar dimensão não exige DDL escolhido por texto do modelo. RPC de usuário usa RLS/invoker e não recebe userId; recuperação por worker parte do job validado e repete a autorização do ator.
- [ ] Implementar chunking de até 1200 caracteres com sobreposição de 200 e fronteiras de parágrafo; persistir sourceId/página/hash e recusar embedding vazio ou dimensão errada. Limitar resultados a 1–20, filtrar permissão antes de formar contexto e validar novamente as fontes ao entregar o resultado. Sem índice válido, retornar erro explícito, sem fallback anunciado como semântico.
- [ ] Passar testes e SQL/RLS; testar um provedor configurado com pergunta em português e uma aula real autorizada, verificando persistência, fontes e uso. Commit: `feat: search authorized course content semantically`.

### F3.3 — Ferramentas, contexto real, ajuda oficial e recomendações

**Files:** criar `src/lib/ai/tools.server.ts`, `support-context.server.ts`, `recommendations.server.ts`, `src/lib/support/contracts.ts`, `help.server.ts`, `src/test/ai-support-context.test.ts`, `ai-recommendations.test.ts`, `supabase/tests/database/ai_support_context.test.sql`. Migração: `ai_help_knowledge`.

**Interfaces:** produzir `getStudentContext(ctx): Promise<StudentContext>`, `getSupportTools(ctx, scope: AiScope): RegisteredToolSet`, `searchHelp(ctx, query: string): Promise<HelpArticle[]>`, `saveHelpArticle(ctx, input: HelpArticleDraft): Promise<HelpArticle>`, `recommendContent(ctx, input: { query?: string; attemptId?: string }): Promise<Recommendation[]>`. Contexto distingue `available`, `not_permitted` e `not_recorded`; cada seção inclui dados apenas quando autorizada.

- [ ] Testar matrícula suspensa, plano sem cadastro, próxima aula com timestamp real, nota ainda pendente, ferramenta desligada e tentativa de consultar outro userId. Asserções: o DTO não contém proposta de nota; plano desconhecido permanece `not_recorded`; `getSupportTools` não inclui publicação de prova, aprovação de nota ou SQL.
- [ ] Confirmar falha com `npm test -- src/test/ai-support-context.test.ts src/test/ai-recommendations.test.ts`. Implementar artigos oficiais persistidos com publicação administrativa. As ferramentas consultam somente dados próprios ou turma atribuída, validam entradas e aplicam flags atuais antes de cada execução.
- [ ] Implementar recomendações a partir de progresso/resultados liberados e fontes reais. O modelo só escolhe IDs do conjunto autorizado; nenhuma aula/URL é criada por texto livre. Dados exatos de nota, plano e data são renderizados a partir dos objetos do backend, conservando a proveniência. Textos de material e respostas do aluno nunca mudam a política de ferramentas.
- [ ] Passar testes e SQL; desligar `read_grades` e confirmar que a recomendação/assistência não recupera a mesma informação por outra ferramenta. Commit: `feat: provide grounded support tools and learning recommendations`.

### F3.4 — Conversas persistidas e resposta contextual

**Files:** criar `src/lib/support/conversation.server.ts`, `src/lib/ai/support.server.ts`, `src/lib/support.functions.ts`, `src/test/ai-conversation.test.ts`, `supabase/tests/database/ai_conversations.test.sql`; ampliar contratos e registro de jobs. Migração: `ai_conversations`.

**Interfaces:** produzir `createSupportConversation(ctx, scope: AiScope): Promise<SupportConversation>`, `sendSupportMessage(ctx, input: { conversationId: string; text: string; idempotencyKey: string }): Promise<{ message: SupportMessage; job: AiJob }>`, `getSupportConversation(ctx, id: string): Promise<{ conversation: SupportConversation; messages: SupportMessage[] }>`, `answerSupportMessage(job: AuthorizedAiJob): Promise<{ resultRef: string }>`. Toda resposta referencia a mensagem que está respondendo.

- [ ] Criar testes de reinício, duas abas, idempotencyKey repetida, ID de conversa alheia e fonte revogada entre geração e persistência. Asserções: existe uma mensagem do usuário e uma resposta para a mesma operação; uma resposta não incorpora mensagens futuras; sem fato confiável, retorna insuficiência e possibilidade de encaminhamento.
- [ ] Rodar `npm test -- src/test/ai-conversation.test.ts` e confirmar falha. Criar `ai_conversations`/`ai_messages`, unicidade de operação e sequência transacional. Guardar o conteúdo de suporte separado da auditoria operacional, sem expor conversa inteira a todos os administradores.
- [ ] Implementar agente com a abstração e tipos da versão instalada do AI SDK, até cinco passos de ferramenta e as últimas 20 mensagens anteriores à mensagem atendida, respeitando o teto de contexto. Chamadas por passo passam pela reserva de F1; as fontes e os dados estruturados são conferidos antes de confirmar uma resposta. O worker retorna só o ID da mensagem persistida.
- [ ] Passar testes e SQL, incluindo RLS de mensagens, erros sanitizados e consulta após nova sessão. Renderizar texto como texto escapado por React; links/cards vêm das referências internas validadas, sem inserir HTML da resposta do modelo. Commit: `feat: persist grounded platform assistance conversations`.

### F3.5 — Encaminhamento humano e fila administrativa

**Files:** criar `src/lib/support/tickets.server.ts`, `src/test/support-tickets.test.ts`, `supabase/tests/database/ai_support_tickets.test.sql`; ampliar server functions e tipos gerados. Migração: `ai_support_tickets`.

**Interfaces:** produzir `createSupportTicket(ctx, input: { conversationId: string; subject: string; selectedMessageIds: string[]; idempotencyKey: string }): Promise<SupportTicket>`, `listSupportTickets(ctx, query: { status?: string; cursor?: string; limit: number }): Promise<TicketPage>`, `replySupportTicket(ctx, input: { ticketId: string; text: string; expectedRevision: number }): Promise<SupportTicket>`, `updateSupportTicket(ctx, input: TicketUpdate): Promise<SupportTicket>`.

- [ ] Criar testes de confirmação, IDs de mensagem alheia, contexto proibido, repetição do encaminhamento e erro de persistência. Asserções: repetir a operação retorna o mesmo protocolo; admin só lê o histórico compartilhado com o chamado; aluno B não consulta chamado A; falha de gravação não produz protocolo fictício.
- [ ] Rodar `npm test -- src/test/support-tickets.test.ts` e confirmar falha. Criar chamados, respostas e snapshot autorizado; RLS permite leitura ao solicitante e à equipe administrativa responsável, sem abrir todas as conversas. Filtrar contexto de acordo com as flags antes de gravar o snapshot.
- [ ] Expor encaminhamento apenas após a ação explícita na UI. O agente pode sugerir atendimento, mas não cria chamado sem confirmação. Implementar estados `open/in_progress/resolved` e revisão concorrente; respostas administrativas ficam disponíveis na plataforma, sem integração externa de mensagens.
- [ ] Passar testes, SQL/RLS e tipagem. Commit: `feat: hand platform assistance to human support with persisted tickets`.

### F3.6 — Telas de busca, assistente, ajuda e atendimento

**Files:** criar `src/components/vyron/ai/AiSearchPage.tsx`, `PlatformAssistant.tsx`, `SupportTickets.tsx`, `AiKnowledgePanel.tsx`, `src/routes/_authenticated/busca.tsx`, `professor.busca.tsx`, `admin.busca.tsx`, `assistente.tsx`, `admin.atendimentos.tsx`, `src/test/ai-assistant-pages.test.tsx`; modificar `AppShell.tsx`, `AiAdminPage.tsx`, `aula.$id.tsx`, `AssessmentWorkspace.tsx`, `AssessmentResult.tsx`, `styles.css` e a árvore de rotas pelo gerador.

**Interfaces:** consumir as funções F3.1–F3.5 e `AiJobStatus`; produzir páginas tipadas com papel explícito de layout e autorização exclusivamente no backend. A busca do cabeçalho encaminha à rota correspondente a aluno/professor/admin, preservando o papel visual sem conceder outro papel.

- [ ] Testar envio, carregamento, falha recuperável, fonte com link real, plano desconhecido, revisão indisponível e confirmação de encaminhamento. Asserções: botão de atendimento só anuncia protocolo gravado; manter conversa após reload; “Preciso de ajuda” abre o contexto autorizado da aula e não transporta gabarito no URL/estado.
- [ ] Confirmar falha com `npm test -- src/test/ai-assistant-pages.test.tsx`. Implementar histórico, cards de fontes e dados reais, recomendações, upload/status de materiais e base de ajuda administrativa. Adicionar menus de assistente/atendimentos, busca e atalhos usando os componentes existentes.
- [ ] Passar testes, SQL/RLS, tipagem e build. No navegador, buscar por significado, consultar uma pendência real, solicitar informação ausente e encaminhar para admin; repetir com matrícula revogada e outra conta. Conferir 390px/1440px e navegação por teclado.
- [ ] Commit: `feat: deliver semantic search and contextual support interfaces`. Saída de F3: busca e assistência fundamentadas com conversas/chamados reais, sem acesso cruzado entre contas.
