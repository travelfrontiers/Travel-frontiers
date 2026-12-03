# Roteiros Travel Frontiers: edição editorial

No Sanity Studio, abre o roteiro e escolhe **Gerar ou rever roteiro**. O mesmo clique abre o rascunho existente ou, se não houver rascunho e o ficheiro de origem estiver anexado, inicia a primeira geração. O estado aparece no diálogo. Não é preciso clicar enquanto o pedido está em curso. Depois, corrige os dias, transportes e refeições no editor e escolhe **Pré-visualizar PDF** ou **Descarregar Word**. Ambos exportam as alterações que estão no editor, mesmo antes de as guardares; exportar não substitui o rascunho guardado nem volta a consultar o gerador de texto.

O PDF usa uma capa fotográfica, apresenta uma síntese em «O dia em 30 segundos» e dá prioridade aos transportes nos dias de transferência. Quando houver espaço, os blocos de manhã e tarde aparecem em duas colunas. O Word conserva o mesmo conteúdo em elementos editáveis, com paginação própria. Os rascunhos anteriores continuam válidos e o lanche é opcional.

As exportações usam o mesmo conjunto de pesquisas de fotografia, até 16 imagens distintas. Em roteiros mais longos, o gerador dá prioridade a uma imagem por base onde exista uma pesquisa utilizável. As fotos do Commons podem faltar se não houver uma imagem elegível ou se o serviço estiver indisponível. Deixa a pesquisa em branco para omitir uma imagem. As fotos que aparecem no PDF incluem créditos.

Os links das refeições mostram o nome do estabelecimento. Confirma o local no Google Maps e substitui a pesquisa automática pela ligação exata no campo respetivo, sobretudo se houver vários estabelecimentos com o mesmo nome. Nos deslocamentos, mantém separados o operador e terminal de ida e de regresso e identifica os horários ainda por confirmar.

Verificação local: `node scripts/check-site-operations.cjs` e `npm run build`. O primeiro usa um rascunho e serviços simulados para verificar as duas exportações, a autenticação, os hiperlinks e a compatibilidade.

### Modelos de geração

O construtor usa `gemini-3.5-flash-lite` para extrair factos e
`gemini-4-hydrogen` com raciocínio baixo para redigir o roteiro. Isto não
altera o modelo por omissão das outras ferramentas nem a chave ou a faturação.
Se o Hydrogen devolver HTTP 503, a redação passa automaticamente para
`gemini-3.8-flash` com raciocínio baixo, sem repetir a extração. A alternativa
partilha o limite de tempo da redação. A validação de JSON mantém-se; erros
de quota (429) não disparam esta alternativa.

### Groq e cobertura de imagens

No Studio de produção, a geração em blocos usa a chave de servidor Groq existente
e o modelo Qwen 3.8 27B. O texto passa pela remoção de identificadores rotulados e
contactos comuns antes da extração. O plano é composto em blocos de até três dias
para caber no escalão gratuito. Os 429 são tratados com espera limitada e
continuação sem repetir blocos concluídos; o utilizador não precisa de novo clique.
O rascunho revisto só é substituído por «Guardar rascunho» e as exportações mantêm
o formato atual.

Na capa e nos dias de visita, o gerador procura um local público concreto e
distinto. O Wikimedia consulta mais opções, tenta uma pesquisa mais curta para o
mesmo local se necessário e procura alternativas quando encontra uma fotografia
já usada. Não usa imagens sem licença verificada nem adiciona imagens a campos
deliberadamente deixados em branco. PDF e Word partilham a seleção de fotografias.
