# Travel Frontiers V2

A página pública é gerada em GitHub Pages. O catálogo e os pedidos usam a aplicação existente em promo.travelfrontiers.pt.

## Onde editar

- O texto, as ligações e a apresentação partilhada ficam em `scripts/templates.cjs`, `scripts/render.cjs` e `v2/common.js`. Os roteiros estão em `v2/trips.js`. Os ficheiros HTML na raiz são cópias da versão inicial. A publicação volta a gerar as páginas a partir dos modelos.
- Cada artigo mantém o ID, as traduções, a ligação original, o URL canónico, os gostos e os comentários. A publicação lê `forum/posts`, `forum/editions`, `forum/comments` e `forum/img`. Um guia sem comentários recebe uma lista vazia apenas na publicação. Os JSON de origem permanecem intactos.
- O catálogo consulta a API pública do site no domínio das promoções. A rotação usa até três ofertas elegíveis no idioma da página. A data limite de reserva é inclusiva, em Lisboa. A página volta a consultar o catálogo quando muda o dia, quando recupera visibilidade e periodicamente durante a visita. Sem ofertas disponíveis, o orçamento direto mantém-se.
- O formulário envia os pedidos para o mesmo processamento do CRM. A origem, o local de partida e a referência da oferta ficam nas notas. Nos seguros, a modalidade fica também no estilo da viagem. O número é o total de viajantes e as idades têm de ser confirmadas antes da cotação. O guia de trabalho está no Studio autenticado.
- O chat Tars só é carregado na página inicial portuguesa após ativação. O Google Tag Manager continua dependente das preferências de cookies.

## Verificação

Executar num diretório de saída novo com Python 3.12 e Node.js. Instalar as dependências de `scripts/forum-pages-requirements.txt`, executar `python scripts/build-forum-pages.py --out _pages` e `python scripts/verify-forum-pages.py _pages`. O teste em Chrome das propostas de alteração usa respostas simuladas para impedir o envio de contactos ao CRM.

A versão pública anterior está no commit 5660ae19673f6227d34a36ea9b020f884dcc95df. Em caso de reposição, preservar os conteúdos publicados entretanto e a separação da ferramenta de seguros.
