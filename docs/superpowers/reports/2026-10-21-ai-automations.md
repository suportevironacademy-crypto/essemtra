# Automações, recuperação e atividade — verificação local

Implementação de F4.1–F4.3, em `feat/platform-ai`. A verificação integral F4.4 e a revisão independente da branch serão registradas em `docs/testing/platform-ai.md`.

## Comportamento verificado

- Publicação de versão gravada, encerramento confirmado de aula ao vivo e entrega de tentativa gravam eventos na mesma transação da alteração oficial. Duplicatas compartilham evento e tarefa. Eventos capturados com a automação desligada permanecem ignorados; geração manual tem permissão separada.
- Automações geram rascunhos ou propostas privadas. Publicação de prova e liberação de nota continuam exigindo confirmação humana. Entregas objetivas ou discursivas em branco dispensam chamada de análise.
- Cada execução tem concessão e token. Um processo antigo não pode gravar prova, proposta, item de análise, extração, índice ou resposta depois de perder a concessão. Alterações de permissão e vínculo durante a chamada impedem os efeitos, preservando o uso efetivamente retornado.
- Recuperação respeita o limite total de três tentativas. Erros permanentes exigem nova solicitação; não há reinício oculto do contador. Consumo interrompido sem resposta permanece desconhecido, com reserva monetária conservadora; reservas comprovadamente não usadas são liberadas.
- Central paginada reúne tarefas próprias, eventos dos cursos sob responsabilidade atual e notificações do destinatário. A leitura persiste no banco; revogação de matrícula remove o acesso aos avisos daquele curso. O contador do cabeçalho vem do agregado real e sua consulta não inicia trabalho.
- Páginas ao vivo usam aulas oficiais, horários cadastrados e encerramento pelo relógio do servidor. Endereço do encontro ausente aparece como não cadastrado. Não há participantes ou transmissão simulados.

## Interrupção real do processo

Com Auth, HTTP e Workflow locais reais, uma chamada controlada foi interrompida encerrando somente o processo Vite de teste. A concessão da tarefa sintética e sua reserva foram expiradas para acelerar a espera de dez minutos. Após reiniciar o mesmo Local World, a retomada terminou na segunda tentativa: um rascunho não publicado, duas solicitações físicas, primeira com tokens/custo desconhecidos e segunda com 120 tokens de entrada e 60 de saída. Nenhuma cobrança desconhecida foi convertida em zero.

## Navegador

Uma conta sintética de aluno consultou a aula sem receber o controle de encerramento. Em nova sessão administrativa, o encerramento confirmado criou evento da versão 2. A página foi deixada durante o processamento; a central mostrou conclusão na primeira tentativa e uma única notificação. “Abrir resultado” abriu o exercício salvo de cinco questões como rascunho. “Marcar como lida” persistiu após recarregar e reduziu o contador para zero.

As automações foram desativadas pelo painel sem remover a permissão de geração manual. A IA local foi desligada ao concluir. Layout confirmado sem transbordamento: viewport 390/documento 375, barra móvel visível e lateral oculta; viewport 1440/documento 1425. A configuração de viewport foi restaurada.

![Central de atividades com resultado salvo](assets/2026-10-21-ai-activity.jpg)

![Central em dispositivo estreito](assets/2026-10-21-ai-activity-mobile.jpg)

## Evidência técnica e limites

F4.3: 13 testes direcionados, suíte completa 223/223, pgTAP 210/210, TypeScript e build Node com saída zero. F4.2 incluiu 16 cenários de falha/recuperação; F4.1 incluiu oito de eventos e transições.

O provedor nas jornadas bem-sucedidas foi controlado por uma interceptação de rede exclusiva do processo local, usando o protocolo real do SDK. Isso não comprova geração paga em produção. A última consulta de créditos do Gateway registrou saldo zero; não houve alteração de cobrança, migração hospedada ou implantação. Toda mutação de teste usou o Supabase isolado em loopback, com registros sintéticos próprios.
