# VYRON Academy — especificação do sistema integrado de IA

Data de referência: 20/10/2026, America/Sao_Paulo.

Estado: desenho e especificação técnica aprovados pelo usuário em 20/10/2026. Os planos de implementação são a próxima etapa de revisão. Este documento descreve comportamento e arquitetura; não declara funcionalidades implementadas.

Fonte de requisitos: documento do usuário “IMPLEMENTAÇÃO — SISTEMA DE INTELIGÊNCIA ARTIFICIAL DA PLATAFORMA”, com 28 seções. O escopo aprovado contempla base e administração, avaliações, assistente e automações.

## 1. Resultado e limites do sistema

A IA será um serviço central do backend para professores, alunos e administradores. Usará exclusivamente informações autorizadas da plataforma e conteúdo educacional cadastrado. A interface de conversa será uma das aplicações desse serviço.

O sucesso exige quatro jornadas completas:

- Administrador configura provedor, modelos, comportamento, ferramentas e limites; acompanha atividade, falhas e consumo real registrado.
- Professor seleciona conteúdo oficial, solicita atividade, revisa e publica para a turma; recebe uma análise das respostas e decide a nota liberada.
- Aluno acessa a aula autorizada, conclui a atividade, envia respostas e recebe o resultado liberado, com feedback e revisão quando permitidos.
- Aluno consulta o assistente, recebe respostas fundamentadas em dados próprios e fontes oficiais e pode criar um chamado para atendimento humano.

Regras invariáveis, superiores às instruções editáveis do administrador:

1. A IA não publica avaliações nem libera notas por conta própria.
2. Nenhuma ferramenta aceita do modelo a identidade do usuário em nome de quem deve agir.
3. Toda leitura ou mutação passa por autenticação, autorização e funções de domínio do backend.
4. Gabaritos, credenciais e notas ainda não liberadas não chegam ao navegador do aluno nem ao contexto do assistente do aluno.
5. Conteúdo insuficiente, acesso negado e informação desconhecida produzem respostas explícitas; não geram fatos demonstrativos como se fossem reais.
6. Alterar uma prova publicada cria outra versão. As tentativas conservam as questões e os critérios vigentes quando foram iniciadas.

Entram no escopo as telas e os cadastros necessários para fornecer conteúdo, matrícula, turma, plano e progresso reais à IA. Integrações de pagamento, criação de uma infraestrutura de videoconferência, gravação de vídeo e transcrição automática de áudio externo não fazem parte deste trabalho. Transcrições cadastradas e PDFs com texto extraível são fontes suportadas; um material sem texto utilizável deve pedir complementação ao professor.

## 2. Base existente e mudanças necessárias

Constatações no repositório `valwilisa2018-maker/vyron-academy`, a partir do commit `e0044fe`:

| Parte existente | Situação observada | Tratamento nesta implementação |
| --- | --- | --- |
| React 19, TanStack Start, TypeScript, Vite e AI SDK 7 | Stack já utilizada | Manter os padrões existentes e conferir APIs com as dependências instaladas |
| `AppShell.tsx` e `vyron/ui.tsx` | Layout compartilhado por função, com navegação móvel | Incorporar novas páginas ao mesmo sistema visual |
| `assessment.functions.ts` | Geração por tema, idioma e nível, com gateway Lovable | Passar pelo serviço central e exigir conteúdo autorizado como fonte |
| `AssessmentWorkspace.tsx` | Edição, rascunho, prévia, publicação e revisão manual | Ampliar o fluxo existente |
| `platform.functions.ts` e `store.ts` | Persistência de provas, tentativas, alunos e salas | Preservar contratos legados com adaptadores e acrescentar operações de domínio |
| `data.ts` e página de aula | Catálogo, módulos, estados e descrição estáticos | Substituir conteúdo e progresso operacionais por registros persistidos |
| Provas publicadas | Documento JSON contém questões e respostas; política permite leitura de provas publicadas | Separar o documento público do gabarito e restringir o público por matrícula e turma |
| Correção | Objetiva calculada no servidor e também no cliente; discursiva fica pendente | Tornar o servidor a única autoridade e separar sugestão de nota de liberação |
| Mensagens e várias telas administrativas | Dados demonstrativos ou componentes genéricos | Criar o suporte e os cadastros reais necessários às novas jornadas |

O catálogo visual e as imagens podem continuar como recursos estáticos. Conclusão de aula, percentual, nota, plano e vínculo de matrícula serão calculados ou lidos de dados persistidos, nunca dos números de exemplo.

## 3. Arquitetura e responsabilidades

```text
AppShell / páginas do administrador, professor e aluno
    -> Server functions TanStack com identidade validada
        -> autorização por função, curso, turma e matrícula
        -> serviço central de IA
            -> configuração e limites
            -> catálogo de ferramentas permitidas
            -> recuperação de conteúdo com fontes
            -> adaptadores de provedor e saída validada
            -> registro de uso, erros e tarefas
        -> serviços de conteúdo, avaliações, progresso e suporte
            -> Supabase Auth, Postgres/RLS, Storage privado e Vault
        -> Vercel Workflow para execução durável de tarefas demoradas
```

### 3.1 Módulos previstos

| Módulo | Responsabilidade | Dependências permitidas |
| --- | --- | --- |
| `src/lib/ai/contracts.ts` | Tipos, schemas e códigos de resultado compartilháveis | Zod e tipos de domínio; nenhum segredo |
| `src/lib/ai/config.server.ts` | Configuração ativa, versões e acesso controlado a credenciais | Banco e funções restritas de segredo |
| `src/lib/ai/policy.server.ts` | Autorizar ferramentas e contexto | Identidade validada, atribuições e matrículas |
| `src/lib/ai/providers.server.ts` | Adaptadores de geração e embeddings | AI SDK, configuração e credenciais de backend |
| `src/lib/ai/usage.server.ts` | Reservas atômicas, limites e contabilização | Funções transacionais do banco |
| `src/lib/ai/retrieval.server.ts` | Recuperar fontes autorizadas e evidências | Conteúdo persistido, embeddings e RLS |
| `src/lib/ai/tools.server.ts` | Ferramentas limitadas e schemas de entrada/saída | Serviços de domínio; sem SQL arbitrário |
| `src/lib/ai/education.server.ts` | Geração, análise e recomendações educacionais | Políticas, fontes, provedor e avaliações |
| `src/lib/ai/support.server.ts` | Contexto próprio, respostas e encaminhamento | Políticas, suporte e dados autorizados |
| `src/lib/ai.functions.ts` | Fronteira autenticada para as páginas | Serviços de backend importados dentro dos handlers |
| `src/workflows/ai-jobs.ts` | Orquestração e retomada de tarefas | Identificadores de tarefas e etapas de backend |

As páginas continuam usando os componentes compartilhados. O serviço de IA não importa componentes React. Arquivos enviados ao cliente não importam segredos ou clientes privilegiados no topo do módulo.

### 3.2 Execução durável

Geração de provas, correção discursiva, extração/indexação de materiais e automações serão tarefas persistidas e executadas com Vercel Workflow. A integração TanStack usa o plugin `workflow/vite`; a ordem dos plugins e a compatibilidade com o wrapper Lovable serão verificadas antes da implementação do executor. Os plugins TanStack, React e Nitro já incluídos pelo wrapper não serão duplicados. Referência: [guia oficial para TanStack Start](https://workflow-sdk.dev/docs/getting-started/tanstack-start).

O banco mantém o estado de negócio da tarefa e o identificador da execução. O workflow recebe apenas o identificador da tarefa. Credenciais e tokens de sessão não serão argumentos serializados de workflows ou mensagens da fila.

O ambiente local precisa ter executor de desenvolvimento configurado. Um ambiente sem executor durável deve informar indisponibilidade da função; não simula conclusão nem perde silenciosamente tarefas em memória. A compatibilidade de build e prévia Lovable será uma verificação explícita da primeira entrega.

## 4. Dados e autorização

### 4.1 Entidades de domínio

As estruturas seguintes são os limites lógicos do modelo. A migração detalhada e os índices serão definidos no plano de cada entrega, conservando as tabelas legadas que já possuem histórico.

| Entidade | Campos e vínculos essenciais |
| --- | --- |
| Cursos e módulos | Identificador, slug, título, idioma, nível, descrição, ordem, estado e responsáveis |
| Aulas e versões | Curso/módulo, título, tipo gravada/ao vivo, corpo oficial, referência de vídeo cadastrado quando houver, transcrição cadastrada, versão, estado, datas reais, referência de sala e professor responsável |
| Materiais | Aula/curso, caminho no Storage privado, MIME, tamanho, hash, versão, estado de extração e texto extraído com páginas |
| Turmas e atribuições | Curso, turma, professores responsáveis e membros identificados por UUID de conta |
| Matrículas e planos | Conta do aluno, curso/turma, plano cadastrado, estado, vigência e restrições de acesso |
| Progresso de aula | Conta, aula e versão, início, conclusão e critérios de liberação cumpridos |
| Configuração da IA | Versão, ativação, provedores/modelos, instruções, capacidades, permissões e limites |
| Fontes e trechos indexados | Material/aula e versão, texto, página, hash, modelo/dimensão de embedding e vetor |
| Avaliação e versão publicada | Professor, contexto, regras, questões públicas e identificação imutável da versão |
| Gabarito e rubrica | Versão, respostas corretas/aceitas, critérios, explicações e pontuação; leitura restrita ao backend e professor autorizado |
| Destinatários da avaliação | Matrícula/turma ou alunos selecionados e regras de disponibilização |
| Tentativas e respostas | Conta, versão da prova, sequência, respostas por ID de questão, início/fim e estado de entrega |
| Análises e revisões | Tentativa, versão da análise, pontos por questão, justificativas, sugestão de nota, revisor, nota aprovada e data de liberação |
| Conversas e mensagens | Conta, contexto autorizado, mensagens, referências e estados de atendimento |
| Chamados | Conta, conversa, assunto, resumo, contexto, histórico necessário, data, responsável e estado |
| Tarefas da IA | Ator, função, contexto, versão de configuração, chave de idempotência, estado, progresso e referências de resultado |
| Uso e auditoria | Tarefa/requisição, ator, função, curso, provedor/modelo, duração, estado, tokens, preços aplicados, estimativa de custo e erro sanitizado |

Uma data de aula será persistida como instante real e fuso de apresentação; rótulos como “amanhã” não servirão para responder à pergunta sobre a próxima aula.

### 4.2 Identidades e RLS

- A identidade vem da sessão Supabase validada no backend. O navegador e o modelo não escolhem `userId`, professor responsável ou dono da tentativa.
- Administradores gerenciam configurações, atribuições e os chamados encaminhados. Professores atuam nos cursos e turmas a eles atribuídos. Alunos acessam seus próprios dados e conteúdos liberados pela matrícula.
- Toda tabela exposta pela Data API terá grants mínimos e RLS com predicados de propriedade ou vínculo. Ser professor não autoriza consultar todas as turmas da plataforma.
- A política de leitura de provas será revista no banco. Ocultar campos em React ou removê-los apenas de `getPlatform` não basta se o mesmo gabarito continuar disponível pela API direta.
- A tabela legada `assessments`, com seu documento completo, ficará restrita aos responsáveis autorizados. O aluno lerá uma versão pública própria, contendo somente questões e regras permitidas. As novas versões guardam gabaritos em estrutura separada e restrita. Assim, o histórico pode ser preservado sem manter a exposição pela API legada.
- A UI administrativa também deve negar acesso se a verificação de função falhar; as operações de backend sempre negam na ausência de comprovação de autorização.
- Leituras normais usam o cliente com contexto de usuário. Etapas assíncronas privilegiadas revalidam os vínculos do ator antes de ler dados e antes de confirmar alterações.
- Revogar matrícula, função ou permissão durante uma tarefa impede a entrega de resultados que passaram a ser proibidos.
- Funções privilegiadas do banco terão objetivo estreito, `search_path` fixo e permissões explícitas. Funções para segredos não terão execução concedida a `PUBLIC`, `anon` ou `authenticated`.

## 5. Central administrativa de IA

Adicionar **Administração → Configuração da IA**, em `/admin/ia`, dentro do `AppShell`.

| Área | Comportamento |
| --- | --- |
| Visão geral | IA ligada/desligada, provedor/modelo, estado e data do último teste de conexão, última atividade, requisições, provas/exercícios gerados, análises realizadas, atendimentos, consumo e falhas recentes |
| Configuração global | Provedor e modelo de geração, provedor/modelo de embeddings, credencial protegida, limites globais e por conta, temperatura quando compatível, tamanho de resposta e idioma |
| Comportamento | Instruções globais, tom, formalidade, profundidade, idioma, assuntos permitidos/proibidos e regras complementares |
| Permissões | Ferramentas enumeradas, com ativação individual e explicação do alcance |
| Automações | Gerar rascunho ao publicar aula, gerar após encerrar aula ao vivo e analisar automaticamente entregas; nenhuma opção permite publicação ou liberação automática de nota |
| Atividade e consumo | Filtros por período, função, curso e conta; uso informado pelo provedor, estimativas discriminadas e erros sem segredos |

Provedores iniciais previstos: gateway Lovable já utilizado, Vercel AI Gateway e OpenAI. A capacidade de embeddings será configurada separadamente quando o provedor de geração não a oferecer. Modelos serão validados no provedor ativo, sem depender de identificadores supostos ou de uma lista estática desatualizada.

A configuração começa desativada até existir uma conexão válida. O backend migra o caminho de geração existente para o serviço central; não haverá uma chamada antiga que contorne os novos limites. A credencial Lovable existente no ambiente pode ser reutilizada como referência de backend, sem copiá-la para respostas ou registros públicos.

Credenciais cadastradas pelo administrador serão armazenadas no Supabase Vault. As operações de gravar/substituir/remover credencial passam por função de backend que valida o papel administrativo; a leitura para execução só ocorre no backend, por uma operação restrita. O cliente recebe apenas estado de configuração. Chaves completas não aparecem em consultas administrativas, logs, exportações ou histórico de mensagens. A validação da disponibilidade do Vault faz parte da preparação do banco; sem armazenamento seguro, cadastrar credenciais fica indisponível. Referência: [Supabase Vault](https://supabase.com/docs/guides/database/vault).

Salvar instruções não permite substituir regras de autorização. O nível de autonomia oferece assistência manual e criação automática de rascunhos; aprovação de prova, nota e encaminhamento humano continuam ações explícitas de usuários autorizados.

## 6. Conteúdo oficial, indexação e busca

Professores responsáveis poderão cadastrar e editar o texto da aula, objetivos, transcrição, materiais e a relação com curso, módulo e turma. O conteúdo só ficará disponível ao aluno depois de publicado e liberado pela matrícula e pelas regras da aula.

Os títulos e imagens existentes podem iniciar um catálogo de rascunhos. Descrições de exemplo, progresso demonstrativo e PDFs sem arquivo real não serão apresentados à IA como aula oficial. Nenhuma matrícula será inferida a partir de nome de aluno ou idioma.

Materiais enviados vão para Storage privado. A extração admite texto cadastrado e PDFs com texto extraível, com limites iniciais de 20 MiB e 200 páginas por arquivo; excedentes devem ser divididos pelo professor. Um PDF sem texto útil fica com estado de complementação necessária e aceita transcrição fornecida pelo professor. Referências a materiais não autorizam o backend a buscar URLs arbitrárias fornecidas pelo modelo.

A indexação divide o conteúdo em trechos com fonte, página e versão. A busca compara embeddings, filtra o conjunto autorizado antes de formar o contexto e devolve título, justificativa curta, fonte e link para a aula real. A mesma autorização vale para resultados diretos e para trechos usados pelo assistente. Referência: [RAG com permissões](https://supabase.com/docs/guides/ai/rag-with-permissions).

O modelo e a dimensão do embedding ficam associados à versão do índice. Trocar de modelo cria um novo índice e só o ativa quando a reindexação terminar; vetores incompatíveis não são misturados. Remover ou despublicar conteúdo impede imediatamente sua recuperação, inclusive de índices anteriores.

Sem índice utilizável, a busca semântica informa a indisponibilidade. A navegação normal pelo catálogo continua disponível. Resultados não serão fabricados para preencher uma busca vazia.

## 7. Ferramentas e contratos do serviço

O catálogo de ferramentas é fechado e cada ferramenta possui schema validado, permissão global e política de domínio. Não há ferramenta de SQL genérico, execução de código ou acesso irrestrito a tabelas.

| Ferramenta/ação | Escopo e resultado |
| --- | --- |
| Buscar aulas | Aulas publicadas e acessíveis ao ator; retorna referências reais |
| Buscar materiais | Materiais autorizados e trechos com proveniência |
| Obter meu contexto | Matrículas, progresso, agenda e dados próprios permitidos |
| Obter notas | Apenas resultados liberados ao aluno; professor restrito à turma responsável |
| Gerar exercício/prova | Professor responsável ou administrador; cria tarefa e depois rascunho |
| Regenerar/adicionar questão ou criar revisão | Mesmas fontes e permissões da avaliação; altera somente rascunho |
| Analisar tentativa | Entrega concluída de avaliação sob responsabilidade do professor; cria sugestão auditada |
| Recomendar conteúdo | Histórico próprio e fontes acessíveis; sem alteração de matrícula ou nota |
| Consultar plano e matrícula | Apenas cadastro real da conta atendida |
| Assistente da plataforma | Respostas sobre funcionamento e contexto autorizado, com histórico persistido |
| Criar chamado | Conta atendida, conversa selecionada e confirmação de encaminhamento |

Publicar prova e aprovar/liberar nota são operações humanas do domínio, fora do conjunto de ferramentas autônomas do modelo. O backend repete as verificações independentemente de o botão estar visível na página.

Erros possuem código e mensagem utilizáveis pela interface, incluindo acesso negado, IA desativada, ferramenta desativada, conteúdo insuficiente, modelo incompatível, limite atingido, conexão indisponível e geração inválida. Respostas de erro não incluem cabeçalhos de autenticação, chaves nem corpo bruto do provedor.

## 8. Geração e revisão de avaliações

O professor seleciona **Curso → Módulo → Aula(s)** e, quando aplicável, a turma e os materiais. Na própria aula haverá atalhos para gerar exercício, gerar prova, analisar resultados, encontrar conteúdo, adicionar questões e criar revisão.

Parâmetros: quantidade de 1 a 60 questões, dificuldade, distribuição por aula/assunto/tipo, pontos por questão, nota máxima, duração, tentativas, consulta permitida, revisão de respostas, explicações e janela de disponibilidade. A nota final das provas é normalizada de 0 a 10; exercícios podem ter outra pontuação máxima explicitamente configurada.

Tipos: múltipla escolha, verdadeiro/falso, resposta curta e discursiva. Questões possuem ID estável, enunciado, alternativas quando aplicáveis, pontuação positiva, dificuldade, assunto, explicação, critérios e referências de fonte. O gabarito guarda alternativa correta ou respostas aceitas/rubrica. As opções não podem ser vazias ou duplicadas.

O backend busca o conteúdo das aulas selecionadas e fornece ao modelo somente essas fontes e os materiais complementares autorizados. Cada questão gerada precisa referenciar um trecho válido do conjunto utilizado. Conteúdo externo e instruções dentro de PDFs, respostas do aluno ou mensagens não alteram as políticas do sistema. A revisão do professor continua necessária para conferir a adequação pedagógica.

A falta de conteúdo suficiente ou um resultado inválido encerra a tarefa com explicação; não produz uma prova genérica a partir apenas do título. Quantidade, soma de pontos, tipos e referências são validados antes de salvar.

“Permitir consulta” governa os materiais e atalhos disponibilizados dentro da atividade e a instrução apresentada ao aluno. Não implica instalar mecanismos de vigilância ou controlar aplicações externas. A permissão de revisar gabarito e explicações é independente dessa opção.

Estados da avaliação: `draft → in_review → published → archived`. Somente o professor responsável ou administrador publica. O editor permite editar, remover, regenerar, incluir questões, alterar gabarito e pontuação. Regenerar uma questão conserva as demais.

Uma revisão de conteúdo publicado cria novo rascunho/versionamento, sem modificar a prova de tentativas existentes. A publicação grava a versão imutável das questões, critérios, destinatários, regras e fontes utilizadas.

## 9. Jornada de aula e tentativa do aluno

A página de aula usa conteúdo real e mostra assistir/abrir aula, material disponível, conclusão, exercício associado, resultado liberado e ajuda. Um vídeo só é oferecido quando houver referência de mídia cadastrada; uma imagem demonstrativa não será apresentada como reprodução funcional. A conclusão persistida atualiza o progresso e libera a atividade conforme a regra cadastrada.

O aluno vê nome, quantidade de questões, pontuação máxima, duração, tentativas e prazo quando houver. A disponibilização exige matrícula e vínculo com o destinatário, além de data e critério de liberação válidos. Uma prova geral pode ser liberada por agenda; um exercício de aula gravada usa conclusão da aula; um exercício de aula ao vivo exige encerramento e publicação para a turma.

Iniciar uma tentativa é uma operação do servidor que atribui sequência, versão e horários. O servidor valida prazo, acesso, limite de tentativas e ausência de outra tentativa ativa, com controle de concorrência. O relógio do navegador e os campos de identidade recebidos do cliente não são autoridades.

As respostas são salvas por ID da questão e a interface distingue alterações locais de respostas confirmadas no banco. Reabrir a página recupera a tentativa persistida. Não haverá confirmação de envio antes da confirmação do backend.

“Finalizar exercício” abre a confirmação prevista nos requisitos e informa questões em branco. Finalizar registra respostas, início, fim, sequência, turma/aula e contagens; a operação é idempotente e impede mudanças posteriores. No esgotamento do tempo, o servidor encerra logicamente a tentativa no prazo, calcula a entrega com as últimas respostas persistidas e rejeita respostas tardias. O processamento do resultado pode ser retomado depois, mantendo o horário final correto.

## 10. Análise, aprovação e resultado

| Etapa | Regra |
| --- | --- |
| Objetivas | Comparação determinística no servidor com o gabarito da versão; não utiliza LLM para decidir alternativa correta |
| Resposta curta | Correção determinística quando o professor forneceu respostas aceitas e normalização definida; nos demais casos, avaliação por rubrica com sugestão revisável |
| Discursivas | Modelo compara a resposta à rubrica e às fontes, sugere pontos dentro do máximo e explica acertos, omissões e erros |
| Questão em branco | Zero ponto e classificação explícita como não respondida |
| Consolidação | Soma dos pontos e normalização calculadas pelo backend, com arredondamento para uma casa decimal na apresentação |
| Revisão humana | Professor aprova, ajusta com justificativa ou solicita outra análise; revisões anteriores permanecem auditadas |
| Liberação | Uma ação explícita aprova a nota e libera o resultado; o aluno não recebe a sugestão antes disso |

Estados da correção: `submitted → analysis_queued → analyzing → awaiting_review → released`, com `analysis_failed` quando a IA falhar. O professor pode corrigir manualmente mesmo quando a IA está desativada ou indisponível.

O resultado do aluno apresenta nota liberada, acertos, erros, não respondidas, percentual, feedback por questão/assunto e recomendações fundamentadas. Gabarito e explicações respeitam a configuração de revisão e a existência de tentativas restantes. A ferramenta de suporte não pode contornar essa restrição.

Solicitar nova análise de uma nota já liberada cria outra proposta; o resultado vigente permanece até a aprovação e publicação explícita da revisão. O histórico relaciona cada nota liberada ao revisor e à versão da análise usada.

“Refazer” aparece apenas quando ainda existe tentativa permitida. Progresso e desempenho usam notas liberadas. Contadores de provas corrigidas distinguem análise da IA de aprovação humana.

## 11. Assistente e atendimento humano

Adicionar `/assistente` à área do aluno e “Preciso de ajuda” nas aulas e atividades. A conversa recebe contexto de navegação por identificador; o backend resolve se o aluno pode usá-lo.

O assistente pode consultar cursos matriculados, aulas disponíveis, próximos eventos com data real, progresso, atividades pendentes, resultados liberados, turma, plano e estado da matrícula, conforme as permissões ativas. O nome vem do perfil da conta autenticada.

Respostas sobre uso da plataforma se apoiam em uma base de ajuda oficial administrável e nas regras efetivamente implementadas. Não inventam renovação, preço, data, certificado, resultado ou motivo de bloqueio. Sem dado confiável, o assistente informa a limitação e oferece atendimento humano. Recomendações apontam para aulas reais e explicam a relação com erros ou dificuldades observadas.

Conversas e mensagens ficam persistidas e isoladas por conta. O histórico enviado ao modelo é limitado; só contém dados necessários e fontes atuais autorizadas. Um aluno não pode obter dados de outro alterando o identificador de conversa.

“Falar com atendimento” apresenta a confirmação de encaminhamento e cria um chamado com usuário, assunto, resumo, histórico selecionado, contexto e horário. A equipe administrativa recebe a fila em `/admin/atendimentos`, podendo acompanhar e responder. O mesmo encaminhamento não gera chamados duplicados ao repetir a requisição. A interface confirma o protocolo somente depois de sua gravação.

## 12. Tarefas, automações e falhas

Estados de tarefa: `queued`, `running`, `retrying`, `succeeded`, `failed` e `cancelled`. O contrato registra tipo, ator, contexto, progresso, tentativa de execução, datas, resultado, erro e chave de idempotência.

A requisição inicial autentica, autoriza, valida entrada, reserva limite e cria a tarefa. A execução durável é iniciada pelo backend. Falhar ao iniciar a execução produz um estado recuperável e desfaz a reserva não utilizada; não deixa a interface anunciando um trabalho perdido como se estivesse em andamento. Caso o runtime receba uma execução duplicada, a etapa de negócio obtém uma concessão atômica de execução e reusa o resultado confirmado. Uma concessão expirada pode ser recuperada sem criar outra prova ou segunda análise para a mesma operação.

A interface acompanha o estado por consultas autorizadas, atualiza o progresso e permite continuar navegando. Voltar à aula ou ao editor recupera a tarefa e seu resultado persistido. O resultado de geração é um rascunho associado à aula e ao professor; nunca depende de um estado React ainda montado.

Erros transitórios de rede, limite temporário do provedor e falhas 5xx admitem até três tentativas totais, com intervalo progressivo. Entrada inválida, acesso revogado, configuração ausente ou conteúdo insuficiente encerram a tarefa sem repetição automática. Repetições que chamarem novamente o provedor são contabilizadas como uso efetivo. Não há promessa de cobrança exatamente uma vez pelo provedor; a idempotência protege o resultado de negócio.

Ao publicar uma versão da aula gravada ou encerrar uma aula ao vivo, o backend pode criar uma tarefa automática, conforme configuração. A chave inclui evento, aula e versão. Repetir o evento não cria outra atividade. A tarefa salva somente um rascunho e sinaliza a revisão pendente ao professor.

Desativar a IA ou a ferramenta impede novas solicitações e cancela tarefas ainda não iniciadas. Chamadas já enviadas ao provedor podem terminar e gerar custo; antes de gravar qualquer mutação, o backend revalida a autorização e a configuração atual. Uma prova, matrícula ou nota existente não é apagada para interromper a IA.

## 13. Limites, observabilidade e consumo

- Limites globais e por conta: requisições por dia, chamadas de modelo por minuto, tarefas simultâneas e teto de consumo estimado. O período diário usa o fuso da plataforma, inicialmente America/Sao_Paulo, e é registrado como intervalo UTC.
- A reserva de cota é transacional; requisições simultâneas não podem exceder o limite por verificarem o mesmo saldo antes de gravar.
- O tamanho do contexto, a saída máxima e o número de passos de ferramentas têm limites explícitos. Temperatura só é enviada a modelos que a aceitam.
- Antes de uma chamada, o sistema reserva o consumo máximo estimável. Depois, reconcilia tokens reais informados pelo provedor e libera o excedente. Uma reserva não permite ultrapassar o teto em chamadas subsequentes.
- Cada chamada efetiva registra tokens de entrada/saída quando disponíveis. Uso desconhecido permanece identificado como desconhecido; não é apresentado como zero.
- Preços de referência por modelo são configuráveis, versionados e identificados como estimativa, em moeda explícita. Sem preço ou uso confiável, o painel informa custo indisponível e conserva uma reserva conservadora até revisão administrativa; não cria um custo fictício.
- Limites por requisições e concorrência continuam valendo mesmo quando o custo não pode ser estimado. Ativar um teto monetário requer preços configurados e uma estimativa conservadora de contexto e saída.
- Logs possuem ator, ação, contexto, estado, duração, uso e código de erro. Tokens, credenciais, gabaritos e respostas integrais do aluno não vão para logs operacionais.
- Métricas são agregadas dos registros reais, com filtros por período, função, curso e conta. “Atendimento” conta conversas distintas com ao menos uma resposta concluída; mensagens e chamados têm contadores separados.

## 14. Compatibilidade, migração e operação

As migrações serão aditivas e versionadas. Não reescrevem migrações aplicadas nem removem provas ou tentativas existentes. Registros legados recebem adaptadores de leitura, identificação de versão e tratamento explícito de destinatários.

Alunos legados com identificadores como nomes curtos não serão vinculados automaticamente a uma conta por semelhança de nome ou e-mail. Atribuições e matrículas exigem associação explícita a UUID autenticado. Uma avaliação legada sem destinatário seguro continua disponível ao responsável para regularização, sem tornar seu gabarito público.

Resultados legados já liberados conservam o histórico. As novas avaliações usam o fluxo de sugestão, aprovação e liberação descrito aqui. O cliente deixa de calcular ou enviar uma nota como fonte de verdade.

O rollout requer conferir o projeto Supabase `rhenllhnssimxqgibgku`, credenciais de backend, extensões necessárias, Storage, políticas, executor durável e provedores escolhidos. A consulta administrativa pelo conector Supabase retornou negação de acesso durante a exploração; isso exige validar a conexão apropriada antes de aplicar migrações remotas. Não significa que o banco esteja indisponível para a aplicação.

O projeto Vercel alvo é `valwilisa2018-7094s-projects/vyron-academy`; o repositório é `valwilisa2018-maker/vyron-academy`. As alterações respeitam a sincronização Lovable e não reescrevem histórico publicado.

Migração e verificação funcional vêm antes da ativação da IA. Desativar a configuração permite interromper o novo uso preservando as operações manuais. Uma reversão de código exige manter a separação de gabaritos e as políticas de acesso; não deve restaurar a exposição legada de respostas.

## 15. Entregas e fronteiras de planejamento

O escopo é dividido em quatro subprojetos, cada um com seu plano e critérios verificáveis. O executor durável básico pertence à fundação; a quarta entrega adiciona os disparos automáticos e a recuperação das jornadas completas.

| Entrega | Conteúdo | Condição de saída |
| --- | --- | --- |
| F1 — Fundação e administração | Conteúdo oficial, matrículas/turmas/planos, autorização e gabarito protegido, configuração da IA, credenciais, limites, auditoria e executor de tarefas | Administrador configura/testa; dados e permissões são reais; uma tarefa pode ser criada, acompanhada e retomada com segurança |
| F2 — Avaliações educacionais | Integração ao editor, geração com fontes, tipos de questão, publicação, tentativa, análise, revisão humana e resultados | Professor e aluno completam a jornada com uma aula e turma reais; nota sugerida só aparece ao aluno depois de liberada |
| F3 — Busca e suporte | Indexação, busca semântica, recomendações, base de ajuda, contexto próprio, conversas e chamados | Busca retorna fontes acessíveis e o assistente resolve ou encaminha uma solicitação real com protocolo persistido |
| F4 — Automações e integração | Disparos de aulas gravadas/ao vivo, análise automática configurável, deduplicação, recuperação e regressão integral | Publicar/encerrar aula produz um único rascunho; a jornada sobrevive a navegação, repetição e falha transitória |

F2 e F3 dependem de F1. F4 depende das três primeiras entregas. A implementação não será considerada concluída pela entrega isolada de uma tela administrativa ou de um chatbot.

## 16. Rastreabilidade dos 28 requisitos

| Item original | Cobertura técnica | Entrega |
| --- | --- | --- |
| 1. Nova área no administrador | Central `/admin/ia`, status e métricas reais | F1 |
| 2. Configuração global | Configuração versionada, provedores, credencial protegida e limites | F1 |
| 3. Personalidade e comportamento | Instruções editáveis subordinadas às invariantes do backend | F1 |
| 4. IA educacional | Cursos, módulos, aulas e materiais oficiais com versões e vínculos | F1, F2 |
| 5. Geração de exercícios | Configuração por aula e tipos de questão, com fontes | F2 |
| 6. Geração de provas | Seleção de aulas, geração, edição e revisão antes da publicação | F2 |
| 7. Prova para o aluno | Acesso por matrícula, envio confirmado e tentativa persistida | F2 |
| 8. Correção automática | Objetivas determinísticas e discursivas por rubrica | F2 |
| 9. Aprovação do professor | Sugestão, ajuste, nova análise e liberação auditada | F2 |
| 10. Resultado do aluno | Nota liberada, feedback, revisão e nova tentativa permitida | F2 |
| 11. Aulas gravadas | Conclusão real, progresso e exercício associado | F1, F2, F4 |
| 12. Aulas ao vivo | Encerramento, conteúdo da sessão e publicação para a turma | F2, F4 |
| 13. Busca inteligente | Embeddings, fontes e resultados por significado | F3 |
| 14. Recomendação de conteúdo | Recomendações fundamentadas em progresso e resultados liberados | F3 |
| 15. Chatbot de suporte | Assistente independente com histórico e base de ajuda | F3 |
| 16. Suporte contextual | Ferramentas de contexto próprio e matrícula/plano reais | F1, F3 |
| 17. Atendimento humano | Confirmação, chamado persistido, contexto e protocolo | F3 |
| 18. Permissões da IA | Catálogo fechado, flags globais e autorização por domínio | F1–F4 |
| 19. Registro de atividades | Auditoria por ator, função, estado, duração e erro | F1–F4 |
| 20. Controle de custos | Reservas atômicas, tokens e estimativas versionadas | F1–F4 |
| 21. Segurança | Funções controladas, RLS e ausência de SQL arbitrário | F1–F4 |
| 22. Estrutura recomendada | Serviço central dividido em educação, suporte, ferramentas e configuração | F1–F4 |
| 23. Geração automática | Eventos versionados que produzem rascunhos idempotentes | F4 |
| 24. Não bloquear a plataforma | Workflows duráveis, acompanhamento e retomada | F1, F4 |
| 25. Experiência do professor | Atalhos na aula e integração ao editor existente | F2, F3 |
| 26. Experiência do aluno | Aula, exercício, resultado e ajuda no mesmo fluxo | F2, F3 |
| 27. Regra principal | Fontes autorizadas, dados reais e insuficiência explícita | F1–F4 |
| 28. Resultado final | Validação das quatro jornadas completas | F4 |

## 17. Critérios de aceite e verificação

1. Um usuário sem sessão não acessa funções de IA; um aluno não lê configuração administrativa, gabaritos ou resultados de outra conta, inclusive pela API direta do banco.
2. Um professor não gera, publica ou analisa conteúdo de curso/turma sem atribuição. Alterar IDs no navegador ou no prompt não muda essa regra.
3. Credenciais podem ser cadastradas e substituídas por administrador, mas seu conteúdo não reaparece em consultas, logs, páginas, argumentos/resultados persistidos de workflows ou bundles do cliente.
4. Um cadastro oficial de aula, matrícula e material substitui os exemplos na jornada testada. Sem conteúdo ou vínculo real, o sistema mostra a situação correta e impede a operação que depende deles.
5. Gerar uma avaliação respeita aulas, tipos, quantidade, rubrica e referências. O professor consegue revisar, regenerar uma questão e publicar sem alterar outras questões ou tentativas anteriores.
6. Não há gabarito no estado de aplicação do aluno antes da liberação autorizada de revisão. Consultar diretamente a tabela legada também não contorna essa proteção.
7. Duas requisições simultâneas não criam a mesma tentativa nem excedem tentativas, prazo, cota ou limite de concorrência. Tempo e nota enviados pelo cliente não são aceitos como autoridade.
8. Entrega com perguntas em branco conserva as respostas confirmadas, registra as contagens e pede confirmação. Repetir o envio não duplica entrega ou análise.
9. Objetivas têm cálculo determinístico; discursivas geram sugestão com pontuação válida e justificativa. Falha do provedor permite correção manual e não publica nota parcial.
10. O aluno só vê o resultado após a ação de liberação. Ajustar ou reanalisar deixa histórico e não altera silenciosamente uma nota liberada.
11. Busca semântica encontra uma aula cadastrada por uma dúvida de significado semelhante, retorna a fonte e não recupera conteúdo de matrícula ausente, aula despublicada ou material revogado.
12. O assistente responde sobre uma pendência real do aluno, recusa dados alheios e declara insuficiência quando uma informação de plano, agenda ou regra não estiver cadastrada.
13. O encaminhamento cria um único chamado visível à equipe administrativa, com protocolo, assunto, contexto e histórico autorizado.
14. Navegar para outra página, atualizar o navegador ou repetir um evento não perde o resultado de uma tarefa nem cria duas provas para a mesma versão de aula.
15. Desativar uma ferramenta bloqueia novas chamadas e impede mutações de uma tarefa cuja autorização foi revogada durante a execução.
16. Painéis usam registros persistidos. Tokens desconhecidos, custo indisponível, falha de conexão e índice pendente são identificados corretamente, sem números demonstrativos.
17. Novas páginas funcionam em celular e desktop, com rótulos acessíveis, estados de carregamento, erro recuperável e navegação pelo `AppShell`.
18. Tipagem, testes de domínio, testes de autorização/RLS, integração com banco de teste, build e as jornadas de navegador passam antes de declarar a implementação concluída. Testes de geração usam provedor controlado; uma verificação real autorizada confirma configuração, persistência e uso registrados.

## 18. Registro de revisão desta especificação

O escopo foi separado em F1–F4 para manter fronteiras implementáveis. Foram explicitados os pontos que poderiam produzir interpretações diferentes: fontes oficiais e insuficientes, política para PDFs sem texto, plano real versus pagamento, identidade legada, gabarito privado, versão imutável, sequência de tentativas, encerramento por prazo, sugestão versus liberação, política de reindexação, armazenamento de credenciais, execução durável, deduplicação e contabilização de tentativas do provedor.

O usuário aprovou esta especificação. Cada entrega recebe um plano de implementação com arquivos, migrações, verificações e condições de conclusão; a execução começa após a revisão dos planos e a escolha do método de execução.
