# Verificação de busca e assistência — F3

Ambiente: branch `feat/platform-ai`, Supabase local isolado em `127.0.0.1:54321/54322`. Nenhuma migração hospedada, publicação ou alteração de cobrança foi executada.

Materiais ficam no bucket privado `academy-materials`. PDF textual, texto UTF-8, arquivo vazio/protegido/corrompido, limites de 20 MiB/200 páginas, hashes e remoção de fontes têm cobertura de integração. O build conserva o worker do PDF.js. Um envio HTTP autenticado produziu duas páginas extraídas, hash persistido, download privado HTTP 200 e Workflow concluído. O seletor de arquivos do Chrome não pôde concluir o envio porque a extensão não permite acesso a arquivos locais; o teste de interface cobre o upload assinado, e a API foi exercitada de ponta a ponta.

A busca usa vetores persistidos com modelo/dimensão por índice. A substituição é atômica; a versão anterior permanece até a nova terminar. Matrícula, publicação, versão da fonte e permissões são verificadas novamente na consulta e na entrega. A busca de arquivos aplica `search_materials` e exclui trechos sem material. Ausência de índice é informada, sem substituição por busca textual anunciada como semântica.

O assistente usa `ToolLoopAgent` do AI SDK instalado, até cinco chamadas/passos conforme o limite configurado. Cada chamada física reserva e registra consumo separadamente. A resposta seleciona referências oficiais e cards tipados de domínio; trechos, notas, preços, datas e URLs vêm do backend. O histórico usa no máximo 20 mensagens anteriores à mensagem atendida. Uma operação repetida conserva a mesma mensagem/tarefa, e há uma única resposta por mensagem. Fontes ou permissões revogadas são verificadas antes da gravação e novamente ao ler respostas antigas.

Chamados exigem uma ação da sessão na interface. A ferramenta da IA somente propõe confirmação. O protocolo nasce na transação persistida, com chave de operação, e uma falha de banco não retorna protocolo. A administração recebe apenas o snapshot das mensagens selecionadas; não obtém acesso à conversa original. Respostas permanecem na plataforma, com estados e revisão concorrente.

## Jornada no navegador

Com contas sintéticas locais e respostas de provedor controladas no processo de desenvolvimento:

- A administração construiu o índice do curso cadastrado, confirmou o material extraído e publicou um artigo de ajuda real no banco local.
- A busca pelo cabeçalho do aluno encaminhou à rota correta, recuperou a aula e abriu seu conteúdo oficial. “Preciso de ajuda” transportou somente `courseId` e `lessonId`.
- O assistente consultou uma entrega pendente real, sem inventar nota; informou que não havia plano cadastrado e declarou insuficiência para um telefone ausente. Recarregar a página recuperou a conversa.
- O chamado `VYR-2026-00000015` compartilhou somente duas mensagens. A administração não recebeu os cards de pendência/plano não selecionados. A resposta e o estado “Em atendimento”, revisão 3, apareceram para o solicitante em nova sessão.
- Outra conta recebeu “Conversa não encontrada” e uma lista de chamados vazia. Suspender a matrícula bloqueou a conversa contextual e eliminou os resultados da busca. A matrícula foi restaurada após a verificação.
- Desktop 1440 px/documento 1425 px e celular 390 px/documento 375 px: sem rolagem horizontal. A navegação por Tab alcançou a confirmação de atendimento. O viewport foi restaurado.

![Atendimento persistido na conta do aluno](assets/2026-10-21-support-result.jpg)

![Assistente e confirmação em celular](assets/2026-10-21-support-mobile.jpg)

## Evidências e limite externo

Migrações reaplicadas integralmente até `20261021182246_ai_support_tickets.sql`. Suíte completa: 194/194 testes da aplicação, 180/180 verificações pgTAP, TypeScript sem erros e build Node concluído. O teste independente do pacote PDF.js carregou o worker e confirmou duas páginas no artefato de produção. Os testes incluem duas abas, limite de passos e consumo por chamada, fonte retirada durante geração, histórico revogado, falha transacional e CAS administrativo.

A jornada de navegador exercitou Auth, HTTP, Storage, Workflow, banco, SDK e registro de uso reais **com tráfego do modelo controlado localmente**. Isso não comprova qualidade ou disponibilidade de um provedor pago. A última consulta autenticada ao Gateway observou saldo zero, e o OIDC local expirou; geração/embeddings pagos continuam sem confirmação bem-sucedida. A IA local foi desativada após a verificação. Nenhum crédito foi comprado.
