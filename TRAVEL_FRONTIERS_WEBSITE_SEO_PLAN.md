# Travel Frontiers — Plano de evolução da homepage, SEO e ecossistema

**Data:** 2026-12-01  
**Estado: ADIADO / NÃO AUTORIZADO PARA IMPLEMENTAÇÃO**  
**Decisão:** direção visual aprovada; execução apenas quando o titular resolver as dependências e pedir explicitamente para retomar.

Este documento não autoriza deploys, mudanças de produção, alteração de workflows, criação de contas/API keys, alterações à agência, nem tratamento adicional de dados dos clientes. A documentação é o único trabalho autorizado nesta fase.

## 1. Objetivo e decisões de design

Evoluir o site de apresentação para uma marca de consultoria de viagens personalizada, inspiradora e credível. A experiência pessoal é a diferenciação, não uma exposição excessiva do consultor. O mock-up editorial da última proposta de 1 de dezembro foi o preferido; o primeiro mock-up excessivamente comercial foi rejeitado.

- Preservar **Travel Frontiers**, logótipo real (`img/logo-new-TF2.png`, verificar variantes existentes), Inter, branco, laranja #F97316, amarelo #FBBF24, texto escuro, botões arredondados e modos claro/escuro existentes. Não redesenhar o logótipo nem introduzir marcas externas.
- Atualizar também as fotografias: hero panorâmico forte, imagens maiores e composição editorial, ritmo visual, espaço em branco e menos cartões/CTAs agressivos. O mock-up é uma referência, não um asset final; a escolha de imagens e o layout final ficam por aprovar. Fotografias próprias quando disponíveis, respeitando autorizações e direitos. Não representar fotografias de terceiros ou IA como viagens próprias.
- Preservar a secção **As Minhas Viagens** com fotografias autênticas das viagens realizadas, destinos conhecidos em primeira mão e dicas reais; pode ser apresentada sem grande destaque do rosto/nome. Distinguir destinos visitados de destinos comercializados. Verificar os números de experiência antes de publicar; não inventar avaliações, casos, preços, contactos ou viagens.
- Não criar motor de pesquisa de voos/hotéis/pacotes, reservas diretas, login de clientes, nem simular inventário ou resultados sem dados. O modelo mantém o pedido de orçamento personalizado através do formulário existente e contacto/WhatsApp.
- Não alterar as referências à agência nesta fase. Qualquer trabalho jurídico/identidade associado à agência é explicitamente fora do âmbito e fica por decisão separada do titular.
- Preservar funcionalidades, navegação, idiomas PT-PT/EN/FR, acessibilidade, links, formulários, CRM e promoções existentes. Sem nova subscrição ou serviço pago.

## 2. Homepage — estrutura proposta

1. Cabeçalho com logótipo original, destinos, serviços, As Minhas Viagens, Guias & Inspiração, Promoções e Sobre/Contacto conforme navegação final. CTA discreto de orçamento.
2. Hero editorial: fotografia renovada, mensagem «O mundo, à tua medida.» (proposta), descrição de viagens personalizadas e CTA existente. Não apresentar uma promessa comercial não comprovada.
3. Serviços em formato leve (viagens à medida, grupos, cruzeiros e restantes serviços efetivamente oferecidos); sem catálogo excessivo.
4. Destinos em destaque: cards fotográficos que ligam a páginas próprias, incluindo Japão, Tailândia, Marrocos, Egipto e, após validação de oferta, Vietname e China/Hong Kong/Macau. A seleção final é editorial.
5. As Minhas Viagens: galeria/diário com fotografias próprias, contexto e ligação a experiências; manter e evoluir o carrossel/galeria atual. Experiência real em vez de exposição pessoal excessiva. Não afirmar experiência num local ainda não visitado.
6. Guias & Inspiração: artigos reais e ligação ao Fórum; não publicar exemplos fictícios do mock-up.
7. Promoções: bloco discreto com ofertas efetivamente válidas; sem preços simulados.
8. Testemunhos reais autorizados, apresentação da forma de trabalhar, contacto e CTA final. Recrutamento, se mantido, em página própria a validar.

Pré-visualizar desktop e mobile, modos claro/escuro, navegação e fotografias. Validar visualmente todas as imagens (incluindo carregamento no protótipo), formatos WebP/AVIF quando adequados, dimensões, texto alternativo, contraste e carregamento otimizado; evitar prejudicar LCP com lazy loading do hero. Aprovação antes de integrar.

## 3. Auditoria SEO/GEO: baseline e decisões

Fonte: Heroic Rankings, *Travel Frontiers – Heroic Five*, 18/11/2026, pp. 1–8, discutida em 01/12/2026. Não são métricas de produção atuais: estimava 3 palavras-chave, 0 relativas a destinos, 2 visitas orgânicas/mês e Ahrefs DR 1,1. A auditoria propôs acesso de bots, HTML individual dos guias, páginas de destino, reputação e identidade consistente.

Revisão de código em 01/12/2026 (branch main, base d1c3845f34ce18be263168caa6e5eaf42d3a3922):
- `forum/post.html` tem title genérico, H1 vazio e carregamento JS de conteúdo; `forum/index.html` carrega lista por JS; `forum/posts/index.json` e JSON individuais são a fonte atual. 12 artigos referenciados no sitemap.
- `index.html`, `en/index.html`, `fr/index.html`: serviços renderizados por JS; aggregateRating com reviewCount=47; canonical/hreflang das homepages já existem e devem ser mantidos.
- `robots.txt` no GitHub permite todos; o relatório identificava bloqueios Cloudflare. Regras efetivas, IPs, respostas HTTP por crawler e dados privados Search Console não foram validados.
- `sitemap.xml` aponta para URLs antigas `post.html?id=...` e lastmod uniforme 2026-11-07. Revisão de traduções e metadados de destino necessária; validar anomalias (Sicília/Bulgária como Madeira, traduções incompletas).
- Confirmar estado real da produção, promoções, HTTPS, duplicados, canonical, links e identidade antes de executar; não assumir que o snapshot ainda é válido.

Prioridades futuras, sujeitas a autorização:
1. Remover marcação de avaliações não sustentada; garantir FAQ e dados estruturados correspondentes ao conteúdo visível. Não gerar avaliações artificiais nem incentivar apenas opiniões positivas. Avaliar elegibilidade do Google Business Profile; se exclusivamente online, considerar testemunhos autorizados/referências independentes e alternativas elegíveis.
2. Verificar seletivamente Cloudflare para crawlers legítimos de pesquisa (Googlebot, Bingbot, OAI-SearchBot, PerplexityBot, Claude-SearchBot e agentes de consulta relevantes). Treino (GPTBot, ClaudeBot, CCBot etc.) é decisão separada; não desativar proteções globais, nem expor CRM/API/áreas privadas. Testar URLs públicas com respostas reais, confirmar logs de bots.
3. Transformar Fórum em páginas HTML individuais estáticas sem mudar aparência ou eliminar funcionalidades. Manter JSON como fonte de verdade e automatizar geração e validação via GitHub Actions; título, H1, descrição, canonical próprio, Article/BreadcrumbList, datas reais, autor verificado, imagem social, links internos e sitemap; index HTML com links reais; PT/EN/FR apenas para traduções válidas, hreflang recíproco. Redirecionar antigas URLs para o artigo correspondente (301, validar query e idioma); inexistentes 404; preservar partilhas, comentários e links antigos. Avaliar migração compatível antes de alterar contratos do bot.
4. Páginas comerciais permanentes por destino e serviço, começando por Japão, Tailândia, Marrocos e Egipto e seguintes conforme oferta e experiência confirmadas. Incluir perguntas reais, exemplos de roteiros e custos apenas quando verificáveis, época, duração, logística, serviços e CTA de orçamento; ligar aos guias, galeria e promoções. Não criar páginas genéricas em massa.
5. Homepage: conteúdos relevantes no HTML inicial (serviços, destinos, artigos), links rastreáveis e navegação coerente; atualizar metadados, acessibilidade, partilhas, desempenho. Consolidar URLs duplicadas e HTTPS após verificar configurações; não inventar dados estruturados. Sitemap por host, apenas URLs públicas canónicas e lastmod quando realmente alterado. llms.txt opcional/baixa prioridade, sem promessas de visibilidade.
6. Promoções: verificar coerência preço/duração/voos/alojamento/validade, dados estruturados quando verdadeiros e suportados; ofertas expiradas claramente marcadas e alternativas atuais ou remoção apropriada. Ligar a páginas permanentes sem preços obsoletos.
7. Medir com Search Console, Bing Webmaster Tools, analytics consentido e origem de pedidos no CRM; estabelecer baseline real, não garantir rankings ou tráfego. Monitorizar indexação, cliques, conversões, páginas válidas, menções de IA e erros. Priorizar procura comercial e qualidade editorial.

## 4. Integrações futuras e dependências

| Área | Trabalho futuro (não implementado) | Dependência / decisão |
|---|---|---|
| Homepage | Protótipo fiel, fotografias novas, páginas de destino | Seleção de fotos próprias/licenciadas, aprovação visual e conteúdo, definição de destinos/serviços |
| Fórum | Gerador estático automático e migração de URLs | Rever JSON, traduções, script/workflow de publicação, comentários, URLs e aprovação do bot |
| Agente editorial | Reutilizar bot separado, drafts e revisão Telegram, gerar metadados e ligações | Acesso ao Mac mini e inspeção da documentação/configuração local; manter contrato atual até migração |
| n8n turismo | Integrar notícias internacionais genuinamente novas no fluxo editorial | Workflow e verificação oficial, deduplicação entre línguas/fontes, bot dedicado futuro; não criar contas/API keys |
| Promoções/redes sociais | Coerência editorial e links estáveis; preservar aprovação Telegram | Inventário e validação de dados existentes, ativos da marca; não inventar preços nem prometer reservas |
| CRM | Origem do pedido/destino e follow-up de avaliações | Rever schema/formulário existentes, consentimento e minimização; sem duplicar cálculo/fluxos, testar segurança |
| Assistente operacional | Aviso privado para pedir feedback após regresso (proposta: +2 dias) | Confirmar regra, canal, deduplicação, não enviar mensagens a clientes automaticamente |
| Cloudflare / analytics | Acesso seletivo, redirecionamentos, dados de referência | Acesso às configurações, verificação de bots, Search Console, consentimento; sem novas despesas |
| Agência | Fora do âmbito por decisão do titular | Não alterar nem antecipar trabalho relacionado |

O titular referiu várias dependências ainda a resolver, não especificadas completamente. Não assumir que esta tabela é exaustiva nem que alguma dependência já está resolvida. Antes de retomar, confirmar as dependências concretas, estado de main/produção e disponibilidade do Mac mini/NAS.

## 5. Sequência de implementação quando autorizada

- [ ] Retomar com o titular: dependências, escopo, estado atual, imagens, métricas e disponibilidade de acesso.
- [ ] Criar branch de implementação a partir da versão atual, não reutilizar cegamente esta base documental. Trabalhar em preview sem publicar em produção.
- [ ] Validar correções técnicas de reputação/crawling e requisitos legais fora do âmbito; implementar apenas o autorizado.
- [ ] Gerador estático Fórum, migração de URLs, sitemap e testes de regressão.
- [ ] Homepage editorial, novas imagens e As Minhas Viagens; validar desktop/mobile, modos claro/escuro e idiomas.
- [ ] Páginas comerciais por destino/serviço, links internos, promoções e formulários.
- [ ] Integrações editoriais, CRM e avisos apenas depois das dependências e aprovação.
- [ ] Rever métricas, acessibilidade, performance, links, SEO, segurança e regressões. Pedir aprovação de publicação; conservar rollback.

## 6. Documentação relacionada

- [Plano CRM](TRAVEL_FRONTIERS_CRM_PLAN.md)
- [Estado CRM](CRM_DELIVERY_STATUS.md)
- [Assistente operacional](CRM_OPERATIONS_ASSISTANT.md)
- [Instruções agente Fórum](forum/AGENT_INSTRUCTIONS.md)
- [Mapa de dependências dos bots](TRAVEL_FRONTIERS_BOTS_ROADMAP.md)

**Regra para retomar noutra sessão:** ler primeiro este documento e os ficheiros relacionados, verificar as diferenças entretanto introduzidas no código, confirmar que o titular quer avançar e não confundir propostas adiadas com funcionalidades implementadas.
