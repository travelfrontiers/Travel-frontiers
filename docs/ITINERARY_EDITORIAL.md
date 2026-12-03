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

### Geração faseada no Admin

O botão continua a iniciar a geração com um clique. O 3.5 Flash-Lite é o modelo
principal em ambas as etapas; a alternativa de redação em caso de 503 continua
a ser o 3.8 Flash. A extração só é executada antes
do primeiro bloco; roteiros com datas conhecidas são redigidos em blocos de até
cinco dias. Cada bloco é validado em relação às datas e aos alojamentos de toda a
viagem e guardado separadamente do rascunho revisto, no mesmo armazenamento privado.
O Admin pede o passo seguinte automaticamente e apresenta os dias concluídos.
Erros temporários têm esperas e tentativas limitadas. Se o diálogo fechar, a geração
não continua em segundo plano: volta a abri-lo para retomar o progresso recente.
Um rascunho que já foi guardado abre sem gastar pedidos de geração.
