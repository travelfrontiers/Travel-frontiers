# Widget privado do CRM (iPhone)
Resumo só de leitura: prestações nos próximos sete dias, prestações vencidas, check-ins pendentes até 14 dias e ações de viagem (tarefas manuais por concluir, voos/hotéis por confirmar e partidas/regressos até 14 dias, incluindo prazos vencidos e reservas sem data). Ações urgentes são as de hoje ou em atraso; o próximo tipo e data não incluem dados pessoais. A contagem de check-ins abertos está incluída na de pendentes. Sem nomes, destinos, localizadores ou montantes no ecrã nem na resposta. Tocar abre o CRM com a autenticação habitual.

## Pré-visualizar sem ligação
1. No Scriptable, cria um script com o conteúdo de `CRM-Travel-Frontiers.js`.
2. Executa-o e escolhe **Pré-visualizar exemplo**. Os números são fictícios.
3. No ecrã principal, adiciona o widget **médio** do Scriptable; em **Editar widget → Script**, escolhe o script. Para mostrar um exemplo dentro do widget, usa o parâmetro `demo`. Retira-o para ligar ao CRM.

## Ligar ao CRM
O resumo não está ativo até o código ser publicado e existir uma chave exclusiva de 32 bytes aleatórios, codificados como 64 caracteres hexadecimais em minúsculas. Cria-a num gestor de palavras-passe configurado para essa política ou localmente com `openssl rand -hex 32`. Não uses palavras-passe do CRM, tokens Sanity, segredos do Supabase ou a chave dos crons. Não coloques a chave no GitHub, no código, num URL ou numa mensagem.

No Vercel, configura `CRM_IPHONE_WIDGET_TOKEN` como segredo em **Production** e publica a alteração aprovada. No iPhone, entra no CRM, abre **Mais → Widget do iPhone → Preparar ligação → Copiar chave**. Remove o parâmetro `demo`, executa o script em Scriptable e escolhe **Ligar ou testar CRM**. Cola a chave diretamente no Scriptable. A chave só é guardada no porta-chaves após uma resposta válida. Para revogar o acesso, retira ou roda a variável e volta a publicar; **Desligar deste iPhone** remove a chave local. A chave apenas dá acesso ao resumo, não ao CRM nem a ações de escrita. iOS decide a cadência efetiva do widget; não é um alerta em tempo real.

## Atualizar um widget existente
Substitui o conteúdo do script existente pelo conteúdo atualizado de `CRM-Travel-Frontiers.js`. A chave mantém-se no porta-chaves, não é preciso emparelhar novamente.

## Verificação
`node scripts/check-crm-iphone-widget.cjs` depois de instalar dependências do projeto. Testa o endpoint e o Scriptable em simulação, incluindo falha do servidor, acesso sem chave e horário de Lisboa. Não lê dados reais nem testa num iPhone físico.
