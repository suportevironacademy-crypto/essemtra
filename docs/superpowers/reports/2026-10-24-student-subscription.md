# Minha assinatura — área do aluno

Atualização após reconexão em 24/10: o histórico hospedado passou a incluir catálogo e assinaturas oficiais. A página agora prioriza `academy_subscriptions`, lê o catálogo de `academy_subscription_plans` e conta reservas do mês de São Paulo. A cota vem da assinatura contratada, mesmo quando difere do catálogo. O ciclo e o período são os registrados; o preço exibido é identificado como valor atual do catálogo. A forma de pagamento continua desconhecida. Matrículas antigas permanecem como alternativa quando não existe assinatura.

`/planos` agora apresenta o catálogo habilitado existente. Não inicia teste gratuito, checkout ou cobrança. As informações abaixo descrevem a primeira implementação, anterior à reconexão; a verificação atual está no [relatório de compatibilidade](2026-10-24-hosted-compatibility.md). As capturas foram atualizadas com uma assinatura oficial sintética no banco local.

Aplicado o visual solicitado em 24/10/2026: página `/minha-assinatura`, atalhos Planos e Minha assinatura no menu compartilhado, cartão vermelho do plano, vigência, uso, renovação, recursos e limites. O layout se adapta ao celular e preserva o menu inferior compartilhado. `/planos` apresenta os planos já vinculados à conta; não foi criado um catálogo comercial ou checkout.

A consulta autenticada lê somente as matrículas da própria conta e os planos vinculados. Vigência é derivada das datas da matrícula; não é apresentada como data de pagamento ou renovação. Uso mensal, cota, cobrança recorrente e forma de pagamento não existem no contrato atual: aparecem como não informados. O botão de gerenciamento explica o atendimento administrativo e oferece links reais. Nenhuma assinatura ou cobrança externa foi alterada.

Verificação: 3 testes passaram (isolamento/ausência de suposições financeiras, apresentação do plano e gerenciamento, falha de consulta). TypeScript sem erros e ESLint dos arquivos novos sem erros. Browser com Auth/Supabase locais reais, conta sintética, plano e matrícula persistidos; navegação pelo menu, diálogo e menu móvel conferidos. Larguras 1920 e 390 sem rolagem lateral. O primeiro teste com banco indisponível expirou; Docker Desktop foi iniciado e os testes passaram após o stack local ficar saudável. Nenhum dado hospedado foi alterado.

![Minha assinatura no computador](2026-10-24-student-subscription.jpg)

![Minha assinatura no celular](2026-10-24-student-subscription-mobile.jpg)
