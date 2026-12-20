# Roteiros · modelos Gemini e revisão do programa

Configuração de 20 de dezembro de 2026. [Abrir o editor](https://promo.travelfrontiers.pt/admin/roteiros) · [Guia de utilização](../GUIA_UTILIZADOR_CRM.md)

## Seleção do modelo

O servidor usa a chave existente `GEMINI_API_KEY` e a operação `generateContent`. A lista autorizada está em [gemini.ts](../src/lib/gemini.ts). O identificador do Helium é `gemini-helium`. Helium e Hydrogen usam o nível de raciocínio `LOW`.

| Tarefa | Primeira escolha | Alternativas por ordem |
| --- | --- | --- |
| Plano global no início de um roteiro longo | Helium | Hydrogen, Flash 3.8, Flash 3.6, Flash-Lite 3.5, Flash-Lite 3.1 |
| Programa diário, excursões e revisão de partes de um dia | Helium | Flash 3.8, Flash 3.6, Flash-Lite 3.5, Flash-Lite 3.1, Hydrogen |
| Extração de dados do ficheiro de origem do roteiro | Flash-Lite 3.5 | Helium, Flash-Lite 3.1, Flash 3.6, Flash 3.8, Hydrogen |
| Traduções e restantes tarefas leves | Flash-Lite 3.5 | Flash-Lite 3.1, Flash 3.6, Flash 3.8, Hydrogen |
| Revisão global facultativa | Helium | Sem substituição automática |

A lista indica a prioridade. O tempo disponível, as pausas e os limites de tentativas podem impedir que o servidor percorra todos os modelos. Importar os dados estruturados do CRM, calcular pagamentos e comissões, abrir um rascunho e exportar o original não requerem o Gemini.

## Revisão global

Quando termina a geração no editor, até ao último dia, o navegador pede uma revisão separada à operação autenticada `quality-review`. Retomar e terminar uma geração também inicia a revisão. Abrir um resultado completo ou um rascunho guardado não a inicia. O botão **Rever roteiro com IA** permite pedir a revisão de um programa existente.

- O [revisor](../src/lib/itinerary-quality.ts) compara atividades, deslocações, ritmo, visitas obrigatórias, alojamentos e horários confirmados reconhecidos nos dados revistos. Procura repetições, desvios, jornadas demasiado longas, descrições vagas, omissões e incompatibilidades. Os textos longos podem ser abreviados. Marcações apenas no mapa não são obrigações.
- O pedido exclui a capa, o documento original, o resumo integral, as notas privadas, os preços dos transportes e as ligações para reservas. Evita introduzir dados pessoais nos campos livres. A filtragem automática não garante anonimização.
- O servidor valida o formato e os números dos dias. Mostra até cinco sugestões em português. Uma resposta inválida é tratada como falha de revisão. Não há pesquisa na Internet nem confirmação de horários ou de disponibilidade junto de operadores.
- Os resultados ficam na memória do editor. Uma alteração ao programa analisado invalida as sugestões. A revisão não modifica nem valida o rascunho, não aparece nas exportações e não impede guardar ou exportar. O botão **Validar roteiro** mantém as regras próprias do CRM.

## Quotas e diagnóstico

Não é necessário ativar faturação, ferramentas de pesquisa ou uma nova chave. A Google disponibiliza o Helium no nível gratuito. Confirma o nível do projeto e os limites efetivos no [Google AI Studio](https://aistudio.google.com/rate-limit). Se o projeto passar a pago, os limites locais não garantem custo zero.

1. Abre **Estado da IA** no editor. O CRM limita localmente o Helium, o Hydrogen e cada Flash a 5 pedidos por minuto e 20 por dia por modelo. Cada Flash-Lite tem tetos locais de 15 e 500. Estes contadores pertencem a uma instância do servidor e podem reiniciar. O CRM deixa de selecionar o Flash-Lite 3.1 a 7 de maio de 2027, segundo a regra local.
2. Um erro 429 do fornecedor coloca o modelo em pausa. A pausa diária termina à meia-noite do Pacífico. A pausa temporária dura pelo menos um minuto e respeita a espera pedida pelo fornecedor. Os erros de modelo inexistente ou retirado suspendem o modelo por 24 horas. Falhas temporárias podem ativar uma alternativa. Erros de autenticação interrompem as tentativas.
3. Na geração, usa **Retomar geração** para aproveitar os dias guardados. Se apenas a revisão falhar, usa **Repetir revisão por IA** mais tarde. Se a revisão receber um limite temporário com espera de 1 a 60 segundos, o editor mostra a hora de Lisboa e volta a tentar uma única vez. Editar o programa ou fechar o editor cancela a espera. A quota diária não desencadeia novas tentativas. Guardar e exportar continuam disponíveis.
4. Nos registos do servidor, procura `gemini_success` com a tarefa e o modelo, ou `gemini_retryable` com o estado. Para confirmar o uso real do Helium, verifica o modelo da tarefa e a atividade do projeto no AI Studio. Não publiques a chave nem o texto de clientes.

## Verificação e reversão

Executa `node scripts/check-gemini.cjs`, `node scripts/check-itinerary-stages.cjs`, `node scripts/check-itinerary-generation-feedback.cjs` e `node scripts/check-itinerary-guide.cjs` com as dependências instaladas. Estes testes simulam o fornecedor. Para verificar a interface, gera um roteiro fictício, abre uma sugestão, guarda e reabre. A reabertura não deve iniciar nova revisão.

Para reverter esta versão, repõe a publicação estável anterior na Vercel e reverte o respetivo commit no GitHub antes da publicação seguinte. Não há migração de dados.

[Novidades do Gemini](https://ai.google.dev/gemini-api/docs/changelog) · [Preços](https://ai.google.dev/gemini-api/docs/pricing#gemini-helium) · [Limites](https://ai.google.dev/gemini-api/docs/rate-limits) · [Descontinuações](https://ai.google.dev/gemini-api/docs/deprecations)
