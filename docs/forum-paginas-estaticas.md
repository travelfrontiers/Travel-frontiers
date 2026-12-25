# Fórum Travel Frontiers: páginas dedicadas

## O fluxo editorial não muda

O bot continua a publicar o JSON do guia, a capa e o índice em
`forum/posts/` e `forum/img/`. Não é preciso mudar o Telegram, o Mac mini, o
n8n, o NAS, os tokens ou o formulário de comentários. Não são feitas chamadas
a IA para construir ou servir as páginas.

A ação **Travel Frontiers - GitHub Pages** lê os mesmos ficheiros, recompõe o
índice público, preserva a página principal atual e publica o site completo
num único pacote. O pacote exclui o código da aplicação, as automações e
documentação interna do repositório, e inclui a secção pública de seguros,
os ficheiros legais, o legado público e o domínio existente.

- Quioto: `https://www.travelfrontiers.pt/forum/guias/quioto/`.
- O caminho português é o principal. Os sufixos `en/` e `fr/` só existem
  quando há conteúdo distinto e identificado no respetivo idioma.
- Os endereços antigos com `post.html?id=…` passam pelo redirecionamento no
  navegador. Conservam os parâmetros de campanha e o fragmento. Se o mapa de
  endereços não existir, a página antiga continua a consultar o JSON.
- Os comentários conservam o identificador antigo e o mesmo formulário.
  A cópia estática do guia não precisa de obter o corpo do artigo por JS.
- O índice já contém ligações sem JS; a pesquisa e os filtros mantêm-se.
- As capas em `forum/img/otimizadas/` estão em WebP (até 1440 × 1000).
  O gerador mantém os seus endereços públicos e evita uma segunda compressão.
  Continua a aceitar novos PNG, JPEG e WebP na pasta `forum/img/`.
- O ficheiro `sitemap.xml` inclui uma cópia das rotas dos guias. A publicação
  recalcula sempre essa lista com os artigos e as traduções disponíveis.
- O sitemap deixa de anunciar as páginas de compatibilidade e contém as
  páginas atuais; o HTML contém canonical, alternâncias e metadados.

## Validação, ativação e reversão

Antes de poderes publicar, valida-se o artefacto também nos pull requests.
A ação não publica a partir de uma branch de trabalho. Enquanto **Settings →
Pages → Build and deployment → Source** estiver em publicação por branch,
a ação verifica o pacote mas não altera o site.

Depois de integrar a alteração em `main`, para ativar seleciona **GitHub
Actions** no campo **Source** do Pages, sem alterar o domínio. Se não
iniciar automaticamente, abre **Actions → Travel Frontiers - GitHub Pages →
Run workflow**, escolhendo **main**. Verifica depois o estado **Publish
verified website**, o guia de Quioto, o link antigo, o índice e a página
principal. Não anunciar o novo URL antes de um teste externo com HTTP 200.

Em caso de falha na geração, a ação para antes de publicar. Para reverter,
repõe a origem anterior do Pages (regista-a antes de a mudar). Enquanto
o domínio servir os ficheiros da branch original sem os dados gerados,
o Fórum usa as rotas dinâmicas anteriores. Não é necessário reverter
o bot ou mexer nos artigos.

## Futuro: mensagem do bot, só quando o Mac mini estiver acessível

O agente editorial deve esperar pela
publicação do commit e devolver o endereço dedicado confirmado no
Telegram, ou avisar se a publicação falhar. Não anunciar como publicado
enquanto o endereço não responder e estiver a servir a revisão esperada.
Manter intactos a criação do artigo, os ficheiros enviados e os comentários.
Não configurar esse passo nem mexer nas credenciais sem acesso ao projeto
do agente no Mac mini.

## Ligações contextuais e migração para V2

O gerador resolve ligações no momento da publicação. Lê o campo opcional `contextLinks` de cada artigo. Para o histórico usa `forum/context-links.json` e, para artigos antigos sem frase editorial, pode aproveitar `relatedPosts`. Constrói apenas ligações para edições publicadas no idioma do leitor. O texto é escapado e o endereço vem do mapa de rotas. A publicação continua sem novas chamadas a modelos e sem alterar os artigos de origem.

Na migração V2, atualizar também o agente editorial do Mac mini. A alteração das instruções no repositório, por si só, não altera o processo que já corre nessa máquina.

1. Incluir na criação do rascunho o catálogo de IDs publicados, destinos, idiomas disponíveis e títulos. Gerar as frases do campo `contextLinks` no mesmo pedido de escrita, apenas se forem úteis. Ver `forum/AGENT_INSTRUCTIONS.md`.
2. Mostrar as sugestões na aprovação existente por Telegram. Manter a publicação automática após aprovação, incluindo as traduções, o identificador do post e os vínculos a comentários e gostos.
3. Reutilizar o mapa de rotas do gerador. Testar Quioto, uma tradução em falta, um destino retirado e um artigo sem relação pertinente. Verificar as ligações nas três línguas e a transição para o formulário de orçamento.
4. Devolver o URL definitivo após verificar a versão publicada. Confirmar também na V2 a política de segurança por cabeçalho HTTP, o chat só a pedido e a revisão das escolhas de cookies.
