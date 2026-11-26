# Revisão final e correções

A única revisão independente examinou `e0044fe..d0e9f93`, somente leitura, com o agente `final_branch_review`. A mesma revisão foi retomada após uma interrupção de uso; não foi aberta outra revisão. O parecer original identificou cinco problemas importantes, nenhum crítico e uma sugestão menor. O autor verificou os efeitos, promoveu a sugestão a importante e realizou uma única rodada de correções com regressões RED → GREEN.

| Achado | Correção e evidência |
| --- | --- |
| Worker antigo podia confirmar extração após perder a concessão | RPC exige token, trava a tarefa e verifica a concessão antes/depois da mutação. O caminho antigo ficou privado. Três regressões executam o handler real com takeover nos caminhos pronto, arquivo ausente e tamanho inválido; nenhuma gravação antiga é confirmada. |
| Busca geral do assistente encontrava índices de cursos alheios e falhava | Descoberta no SQL filtra pelo ator antes do limite. Testes passam pelas ferramentas reais de aulas e materiais no ToolLoopAgent/worker, com curso alheio indexado e revogação posterior de matrícula. |
| Publicação/edição/encerramento escondia o material da versão anterior | Cada versão recebe novos vínculos e fontes para o mesmo arquivo privado imutável. Hash/texto originais permanecem intactos; arquivo removido não reaparece. Testes incluem publicação, edição, encerramento ao vivo, download, índice, criação da tarefa automática e apenas um objeto físico. |
| Queda entre mensagem e enqueue deixava conversa sem recuperação | Mensagem e tarefa são persistidas na mesma transação; o envio ao executor permanece retomável. Perda da resposta HTTP após commit, rollback da criação do job e duas execuções concorrentes preservam uma mensagem, um job e uma resposta. |
| Catálogo antigo ficava fisicamente preservado, mas inacessível na interface | `/acervo`, acessível nos três menus e nos catálogos, integra adaptadores de cursos, aulas, materiais, planos, certificados, matrículas, progresso e salas. Usa a RLS original da sessão e identificação de versão, sem deduzir contas por nomes. Conteúdo/URLs passam por validação e campos desconhecidos não saem do backend. Gravações existentes usam URL temporária após duas verificações da sessão autorizada. Formatos sem contrato reconhecido têm indicação de regularização. Não há conversão automática em fonte de IA. |
| Diagnóstico ignorava dimensão reduzida configurada | Reclassificado como importante: a validação obrigatória impedia ativar uma configuração válida. O diagnóstico agora solicita a mesma dimensão usada pela execução. Provedor controlado retorna dimensão padrão diferente e respeita a dimensão solicitada; a regressão falhou antes e passou após a correção. |

Verificação após recriação integral do banco local, incluindo as quatro migrações de correção: **244/244 testes da aplicação em 44 arquivos; 214/214 verificações pgTAP em 17 arquivos; TypeScript sem erros**. O lint global mantém 6.452 erros preexistentes em 100 arquivos, com zero erro novo na comparação exata com a base; 32 avisos permanecem. Não foi enfraquecida nenhuma regra.

Build Node e build nativo Vercel concluídos com saída 0. O pacote PDF autônomo carregou seu worker e confirmou duas páginas e o texto da segunda. O bundle nativo gerado em Windows serve como verificação de empacotamento; uma publicação deve reconstruir na infraestrutura Vercel de destino.

A sessão de navegador local final confirmou o menu Minha assinatura e a leitura de plano/matrícula, além da navegação acervo → curso anterior → aula e conclusão persistida. O acervo foi conferido em desktop e 390px (documento 375px), sem rolagem lateral. A conta era sintética e a sessão foi encerrada ao terminar. Nenhuma função administrativa hospedada foi alterada.

![Aula anterior e conclusão preservadas](2026-10-24-legacy-catalog.jpg)

![Acervo no celular](2026-10-24-legacy-catalog-mobile.jpg)

O primeiro replay esbarrou em `Unsupported Config Type` no perfil da CLI; `SUPABASE_PROFILE=supabase` foi usado apenas no processo e restaurado em seguida. O perfil salvo permaneceu intacto. Após o reset, o proxy local devolvia 502 ao Storage, enquanto o serviço estava saudável; reiniciar somente `supabase_kong_rhenllhnssimxqgibgku` restabeleceu listagem e assinatura privada. Uma integração antiga excedeu o limite de teste de 5s durante inicialização fria (9,5s) e passou isoladamente em menos de 1s; esse teste recebeu 15s, mantendo todas as asserções e os limites de produção. A suíte completa passou após essas correções de ambiente/teste.

O layout “Minha assinatura” solicitado depois da revisão está em commit separado, com três testes e conferência de navegador própria: [relatório visual](2026-10-24-student-subscription.md).

Os pontos que o revisor não julgou continuam explícitos: sucesso/qualidade de geração paga não comprovado; funcionamento após implantação e migrações remotas não comprovado; envio efetivo Brevo e sessões externas LiveKit não exercitados. Não houve compra, envio de mensagem externa, push, merge ou implantação. O saldo Gateway anteriormente observado era zero. Esses limites não foram convertidos em sucesso.

Uma nova leitura do GitHub confirmou `origin/main=e0044fe`, sem avanço concorrente. Em 24/10 a CLI Supabase devolveu 401 por token inválido e o conector continuou sem permissão; o novo inventário remoto depende de reconexão antes da publicação. A tentativa de renovação abriu a tela normal de login para o usuário, sem solicitar senha no chat. O histórico remoto preservado e testado localmente é o capturado em 22/10.

Decisões e respectivos custos: [registro completo](../../testing/platform-ai-decisions.md). Nenhum achado menor ficou adiado após a reclassificação.

Atualização após reconexão em 24/10: a autenticação da CLI foi renovada com o usuário e o projeto `VYRON ACADEMY` foi confirmado saudável. O novo inventário revelou seis migrações hospedadas adicionais, preservadas integralmente no repositório. A compatibilidade com as assinaturas e restrições administrativas atuais foi preparada e verificada localmente; detalhes no [relatório de compatibilidade](2026-10-24-hosted-compatibility.md). O erro 401 acima descreve a tentativa anterior, já resolvida.
