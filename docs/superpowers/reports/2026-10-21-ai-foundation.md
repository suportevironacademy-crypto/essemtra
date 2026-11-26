# Execução F1 — Fundação da IA e conteúdo oficial

Implementação na branch `feat/platform-ai`, a partir de `e0044fe`. Nenhuma alteração de schema, publicação ou dado foi enviada ao ambiente hospedado nesta etapa.

## Resultado

- Identidade por `user_roles`, autorização por curso/turma/matrícula e nova checagem no executor privilegiado.
- Catálogo persistido com versões de aula, vínculo docente, matrícula, plano e conclusão. Edições usam revisão para impedir sobrescrita concorrente.
- Projeção pública de avaliações legadas sem gabarito e sem notas pendentes; envio e liberação autorizados no servidor.
- Configuração administrativa versionada, credenciais protegidas, catálogo de modelos, diagnóstico, reservas atômicas de consumo e jobs duráveis com recuperação e até três execuções.
- Páginas de cadastro, curso, aula, progresso e alunos do professor conectadas aos registros oficiais. Vídeo ausente e preço desconhecido permanecem ausentes.

## Verificação

F1.8: **80 testes de aplicação**, **78 verificações pgTAP**, TypeScript e build de produção Node passaram. F1.6 também verificou o build nativo Vercel com a função Workflow e seu gatilho de fila. Replay integral das migrações foi realizado somente no Postgres local isolado.

No navegador, com contas reais do Auth local: administrador criou curso/módulo/aula, atribuiu professor e matriculou aluno; professor conferiu conteúdo e lista de alunos; aluno concluiu a aula, saiu, entrou novamente e manteve a conclusão. Aula de outro curso, perfil de aluno fora da atribuição e corpo da aula com matrícula suspensa foram negados. A matrícula sintética foi restaurada. Central de IA conferida em 390 e 1440 px.

O diagnóstico real utilizou OIDC do projeto Vercel, IDs e preços do catálogo, IA global desligada, máximo de três chamadas e teto diário de **USD 0,01**. O job durável terminou `failed/PROVIDER_UNAVAILABLE` após três tentativas. Foram persistidos três eventos de falha: tokens e custo real não informados permanecem `null`; cada reserva reteve 433 micros de orçamento. A consulta autenticada de créditos informou saldo **0**. Portanto, geração real, ferramentas e embeddings **ainda não foram confirmados nesse provedor**. Os protocolos correspondentes passaram com o SDK real e rede controlada. Nenhum crédito foi comprado e nenhuma configuração de cobrança foi alterada.

Referências consultadas: [catálogo e preços por token do Gateway](https://github.com/vercel/ai/blob/main/content/providers/01-ai-sdk-providers/00-ai-gateway.mdx), [dimensão padrão do embedding](https://developers.openai.com/api/docs/guides/embeddings).

## Decisões e pendências

- Mantida `academy_course_enrollments`, pois o banco existente já tinha outra tabela de matrícula ligada ao legado.
- Builds locais usam Node e builds Vercel usam seu preset nativo, necessário para Workflow. Wrapper e componentes Lovable foram preservados.
- Nomes no roster docente vêm de busca limitada aos UUIDs autorizados, com nova checagem antes do retorno; acesso global a perfis não foi aberto.
- Preços de embedding somente de entrada são aceitos no catálogo. Campos desconhecidos não são convertidos em custo zero.
- O logo oficial existente aponta para uma rota de asset Lovable que retorna 404 também no host Vercel existente. A arte não foi substituída ou redesenhada. Falta uma origem portátil do arquivo oficial.
- Avaliações novas, extração/busca, suporte e automações seguem nas etapas F2–F4 já aprovadas. A falha externa por saldo não interrompe a implementação e não será apresentada como conexão funcional.

As decisões detalhadas e evidências de vermelho/verde estão registradas no ledger local de execução. A revisão independente de toda a branch fica ao final dos quatro planos.
