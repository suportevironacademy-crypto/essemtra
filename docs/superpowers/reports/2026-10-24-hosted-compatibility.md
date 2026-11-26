# Reconexão e compatibilidade com o projeto hospedado

Em 24/10/2026, o usuário concluiu o login e a CLI confirmou acesso ao Supabase `rhenllhnssimxqgibgku`, projeto `VYRON ACADEMY`, saudável. Foram feitas leituras de metadados e histórico; nenhum esquema, aluno, cobrança ou configuração hospedada foi alterado.

Seis migrações já hospedadas foram recuperadas byte por byte e incorporadas ao histórico local: separação dos portais de cadastro, agenda administrativa, assinaturas de alunos, catálogo atualizado, interrupção de novos períodos gratuitos e exercícios antigos exclusivos do administrador. O histórico existente foi preservado, sem reparo de versões ou reescrita Git.

A página `/minha-assinatura` consulta a assinatura da própria conta, com ciclo e período registrados. A cota contratada prevalece sobre o catálogo: uma assinatura de seis aulas continua com seis mesmo quando o plano atual oferece oito. O uso conta reservas no mês da aula em São Paulo. O preço é identificado como valor atual do catálogo, sem representar pagamento histórico; forma de pagamento permanece desconhecida. `/planos` mostra o catálogo habilitado, sem iniciar checkout, renovação ou teste gratuito.

O atendimento por IA lê a assinatura oficial respeitando as permissões existentes e preserva preço histórico desconhecido. A edição e exclusão das avaliações antigas continuam exclusivas do administrador, inclusive pela API do backend. A autoria docente das avaliações canônicas permanece independente. Benefícios comerciais não geram matrículas canônicas por inferência.

Verificação do banco e da aplicação: replay integral local com a nova migração `20261024201840_ai_hosted_contract_compatibility.sql`; **250/250 testes em 44 arquivos** e **222/222 verificações SQL em 18 arquivos**. Os testes confirmam isolamento entre alunos, cota contratada diferente do catálogo, reserva no mês seguinte, ausência de alterações financeiras, contexto real do plano e bloqueio de autoria antiga por professor.

As migrações adicionais existem apenas no histórico local desta branch até uma publicação autorizada. O funcionamento hospedado após implantação e uma geração paga bem-sucedida permanecem pendentes. A IA continua desativada; nenhum crédito foi comprado e nenhuma mensagem externa foi enviada.
