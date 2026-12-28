const categories=['destinos','restaurants','atividades','dicas']
const topics=()=>['Todos|All|Tous','Destinos|Destinations|Destinations','Gastronomia|Food|Gastronomie','Atividades|Activities|Activités','Dicas|Tips|Conseils']
function guideCard(g){
 return `<a class="guide" href="${safe(g.url)}"><div><img src="${safe(g.thumbnail)}" width="${g.width}" height="${g.height}" alt="${safe(g.title)}" loading="lazy" decoding="async"></div><small>${safe(g.destination)} · ${safe(g.read)}</small><h3>${safe(g.title)}</h3><span>${safe(g.excerpt)}</span></a>`
}
function featuredGuides(){
 const list=['quioto-japan','japan-tokyo-itinerary','4-dias-costa-amalfitana-italia-imperdiveis'].map(id=>entries.find(g=>g.id===id))
 return [...new Set([...list,...entries].filter(Boolean))].slice(0,3).map(guideCard).join('')
}
function archive(){
 const found=entries.filter(g=>(!topic||categories[topic-1]===norm(g.category))&&norm([g.title,g.destination,g.excerpt,...g.tags].join(' ')).includes(norm(query)))
 return found.length?'<div class="cards guides">'+found.map(guideCard).join('')+'</div>':'<p role="status">'+t('Nenhum guia encontrado.|No guides found.|Aucun guide trouvé.')+'</p>'+act('clean',reset)
}
