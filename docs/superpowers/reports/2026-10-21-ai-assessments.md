# Verificação de avaliações — 21/10/2026

Ambiente: Supabase isolado local, Auth real local, navegador Chrome e aplicação HTTP em `127.0.0.1:5173`. Somente contas e conteúdo sintéticos de verificação. Nenhuma migração aplicada ao Supabase hospedado.

A professora autenticada criou manualmente uma prova baseada no texto oficial da aula, com múltipla escolha de 3 pontos e resposta curta de 7 pontos. O editor salvou o rascunho e publicou uma versão imutável para a conta selecionada por UUID. No aluno, o início recebeu sequência, revisão e prazo do servidor. Uma resposta foi salva, recuperada após recarregar a página e entregue mediante confirmação de uma questão em branco.

Antes da revisão humana, o aluno viu apenas “Aguardando correção do professor”. Na professora, solicitar análise com IA desligada retornou a indisponibilidade esperada, mantendo a correção manual disponível. A confirmação humana liberou 3/10. Em uma nova sessão, o aluno viu a nota 3,0, 30%, um acerto, nenhuma resposta incorreta, uma questão em branco, o comentário e os detalhes permitidos pelas regras. O progresso contabilizou uma atividade liberada, média 3/10. A conclusão da aula foi confirmada no servidor e a lista mostrou somente atividades vinculadas à aula.

Uma atividade fora do prazo não ofereceu início. A URL de uma versão sem destinatário autorizado mostrou indisponibilidade, sem carregar questões. O resultado foi inspecionado em 1440 px e 390 px, sem rolagem horizontal. A configuração temporária de viewport foi restaurada.

![Resultado autorizado em uma conta sintética local](assets/2026-10-21-assessment-result.jpg)

Testes automatizados cobrem geração estruturada com provedores controlados, fontes, versões congeladas, publicação, acesso entre contas, revisões concorrentes, prazos duráveis e varredura SQL, correção determinística, propostas privadas, liberação humana e regras de revisão. A interface cobre fila de autosave, edições durante uma gravação pendente, falha preservando texto, conflito com recarga/reaplicação explícita, recuperação após reload, prazo do servidor e limite real de tentativas.

A geração real com IA permanece sem confirmação: o Gateway autenticou, mas a conta consultada estava com saldo zero. Não houve compra de créditos. O fluxo de navegador acima usa autoria e correção manuais; os testes de geração usam respostas controladas e não comprovam uma chamada paga ao modelo.

Validação final: 141 testes da aplicação e 127 verificações pgTAP aprovados; TypeScript e build Node aprovados. Migrações locais reproduzidas do início ao fim. A revisão única de toda a branch ocorrerá após os planos de busca, suporte e automações.
