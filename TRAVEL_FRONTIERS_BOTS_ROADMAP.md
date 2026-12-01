# Travel Frontiers — Bots e automações: dependências e evolução adiada

**01/12/2026 — PENDENTE. Documentação apenas.** Não alterar bots, credenciais, webhooks, workflows, tarefas agendadas ou deploys até autorização explícita. Este mapa complementa as instruções próprias de cada projeto, não as substitui.

## Mapa de projetos e fronteiras

| Componente | Estado de referência / fonte | Próxima evolução (adiada) |
|---|---|---|
| Agente editorial Fórum | Projeto local separado no Mac mini, documentação do contrato de publicação em [forum/AGENT_INSTRUCTIONS.md](forum/AGENT_INSTRUCTIONS.md). JSON + imagem + índice, sem Sanity. | Manter drafts e revisão Telegram; após implementar gerador estático, publicar artigos HTML de forma automática a partir dos JSON; validar traduções, metadados, links e URL estável. |
| Turismo internacional n8n | Briefing de notícias distinto do agente editorial; usa temporariamente o bot Telegram do briefing tecnológico por decisão do titular. | Filtrar notícias genuinamente novas e acionáveis; deduplicar eventos entre publishers/línguas, verificar fontes oficiais, alimentar drafts do Fórum para aprovação; bot dedicado no futuro. |
| Briefing AI/tecnologia n8n | Workflow no NAS, 08:00 Europe/Lisbon, RSS, deduplicação/categorias e notificação global de erros (estado relatado, não revisto nesta sessão). | Integração privada com Ollama no Mac mini para resumos e relevância; aguardar acesso ao Mac mini. Não misturar temas nem alterar workflow operacional. |
| Promoções / redes sociais | Site de promoções, automações Telegram e Instagram existentes; aprovação humana. | Preservar aprovar/publicar, rejeitar, regenerar, dimensões e logótipo real; melhorar consistência de dados, imagens e URLs por destino. Não mudar publicação, API ou tokens agora. |
| Deal Finder | Projeto separado de pesquisa de voos/hotéis; ideia explicitamente adiada. | Retomar apenas por pedido; origens Portugal, validação determinística de preços, Telegram, reutilização de componentes, preferencialmente sem novos APIs/contas. Não incorporar motor de pesquisa na homepage. |
| CRM Operations Assistant | [Instruções operacionais](CRM_OPERATIONS_ASSISTANT.md), workflow n8n/travel-frontiers-operations.json. | Proposta de aviso pós-viagem (+2 dias a validar) para pedir opinião honesta, sem envio automático ao cliente; deduplicação e privacidade. Não alterar alertas, finanças ou comandos existentes. |

## Princípios editoriais comuns

- Separar notícias, conteúdo de inspiração/roteiros, promoções e operação CRM. Nada de publicação automática de notícias sem aprovação explícita.
- Notícias: fontes e datas verificáveis, relevância internacional e para clientes, evitar repetir o mesmo acontecimento em línguas/fontes diferentes, conselhos genéricos e informações de vistos não verificadas.
- Guias: conteúdo original útil, experiência real apenas quando confirmada, sem fotografias fictícias como pessoais, sem testemunhos ou preços inventados. PT-PT/EN/FR reais; não marcar conteúdo português como tradução.
- Preservar contratos, funcionalidades, dados e credenciais existentes; não guardar segredos, documentos ou dados pessoais neste repositório. Não criar serviços pagos ou novas chaves API.
- O motor de SEO futuro pertence à geração do site, não a um novo bot nem a uma alteração imediata do bot editorial. Testar a compatibilidade da publicação e manter aprovação humana.

## Retoma

Ler [TRAVEL_FRONTIERS_WEBSITE_SEO_PLAN.md](TRAVEL_FRONTIERS_WEBSITE_SEO_PLAN.md). Confirmar dependências não especificadas, acesso ao Mac mini/NAS, estado dos projetos locais, workflow, versão do código e autorização. Os ficheiros locais e instâncias n8n não foram inspecionados nem modificados nesta atualização documental; sincronizar esta decisão com a documentação local quando o acesso estiver disponível, após verificar diferenças. Este mapa não certifica o estado operacional dos bots. Não executar as tarefas adiadas só por constarem no documento.
