# Fórum Travel Frontiers: páginas dedicadas

## O fluxo editorial não muda

O bot continua a publicar o JSON do guia, a imagem original e o índice em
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
- O sítio serve as capas **WebP**, com o endereço antigo das fontes
  preservado para compatibilidade. Não se apagam originais nem se reescreve
  o histórico Git. Uma limpeza de ficheiros é um trabalho separado.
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

A única adaptação do agente editorial a considerar depois é esperar pela
publicação do commit e devolver o endereço dedicado confirmado no
Telegram, ou avisar se a publicação falhar. Não anunciar como publicado
enquanto o endereço não responder e estiver a servir a revisão esperada.
Manter intactos a criação do artigo, os ficheiros enviados e os comentários.
Não configurar esse passo nem mexer nas credenciais sem acesso ao projeto
do agente no Mac mini.
