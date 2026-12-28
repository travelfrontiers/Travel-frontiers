let offers=[], filters=[0,0,0,0], failedFeed=false
const activeOffers=()=>promotionSelection.select(offers,langs[lang]).map(o=>offers.indexOf(o))
const offerPhoto=o=>'<img loading="lazy" decoding="async" src="'+safe(o.heroImage)+'" alt="">'
const fare=o=>t('Desde|From|Dès')+' <strong>'+new Intl.NumberFormat(['pt-PT','en-IE','fr-FR'][lang],{style:'currency',currency:'EUR'}).format(o.price)+'</strong> '+t('por pessoa|per person|par personne')
function terms(o){
 const plans={TI:'Tudo incluído|All inclusive|Tout compris',PC:'Pensão completa|Full board|Pension complète',MP:'Meia pensão|Half board|Demi-pension',APA:'Pequeno-almoço|Breakfast|Petit-déjeuner',SO:'Só alojamento|Room only|Hébergement seul'}
 return [o.duration, Object.hasOwn(plans,o.regime)?t(plans[o.regime]):o.regime].filter(Boolean).map(safe).join(' · ')
}
// Localise city references in display copy only. Preserve hotel names, identifiers and links.
function localiseOffer(o){
 if(langs[lang]!=='pt'||o.location?.trim()!=='Milan')return o
 const city=text=>text?.replace(/(^|\b(?:em|a|para|de|por|até) )Milan(?=$|[\s.,:;!?])/gu,'$1Milão')
 return {...o,location:'Milão',title:city(o.title),subtitle:city(o.subtitle),
   details:o.details?.map(p=>({...p,text:city(p.text)}))}
}
function offerCard(o,featured=false){
 return `<a class="${featured?'deal':'offer'}" href="${urlForOffer(o)}"><div class="photo">${offerPhoto(o)}</div><h3>${safe(o.title)}</h3><span>${terms(o)}</span><div class="fare">${fare(o)}</div><span class="under">${t(learn)}</span></a>`
}
function highlights(){
 const list=activeOffers().slice(0,3).map(i=>offers[i])
 if(!list.length)return altQuote()
 return `<section id="destaques" class="wrap block"><div class="sectionhead"><h2>${t('Promoções <em>em destaque</em>|Featured <em>offers</em>|Offres <em>du moment</em>')}</h2>
 <a class="under" href="${pathFor('promocoes')}">${t('Ver todas as promoções|View all offers|Voir toutes les offres')}</a></div>
 <div class="cards count-${list.length}">${list.map(o=>offerCard(o,true)).join('')}</div></section>`
}
function cataloguePage(){
 const active=activeOffers().map(i=>offers[i])
 const destinations=[...new Set(active.map(o=>o.location||o.title))]
 const durations=[...new Set(active.map(o=>o.duration).filter(Boolean))]
 const choices=[
  ['Destino|Destination|Destination','where',['Todos|All|Tous',...destinations.map(safe)]],
  ['Duração|Duration|Durée','duration',['Qualquer|Any|Toutes',...durations.map(safe)]],
  ['Regime|Board|Pension','board',['Todos|All|Tous',...new Set(active.map(o=>o.regime).filter(Boolean).map(safe))]],
  ['Preço por pessoa|Price per person|Prix par personne','limit',['Qualquer|Any|Tous','≤ 500 €','≤ 1 000 €','≤ 1 500 €','≤ 2 000 €']]
 ]
 return `<section class="banner offer-banner" id="offer-banner" aria-label="${t(dealName)}"></section>
 <div class="wrap listing"><div class="filters" id="ofilters" ${active.length?'':'hidden'}>${choices.map(([a,b,c],i)=>field(a,b,c,filters[i])).join('')}</div>
 <div id="results"></div></div>${active.length?altQuote():''}`
}
function filterOffers(){
 const values=[...document.querySelectorAll('#ofilters select')].map(e=>e.selectedIndex>0?e.selectedOptions[0].textContent:'')
 const [place,duration,regime]=values
 const list=activeOffers().filter(i=>{
   const o=offers[i]
   return (!place||place===(o.location||o.title))&&(!duration||duration===o.duration)&&(!regime||regime===o.regime)&&(!filters[3]||o.price<=500*filters[3])
 })
 mountBanner(list)
 if(!activeOffers().length){
  $('#results').replaceChildren()
  if(failedFeed)$('#offer-banner p').textContent=t('Não foi possível carregar o catálogo. Podes pedir um orçamento diretamente.|Could not load offers. Request a quote directly.|Catalogue indisponible. Demande un devis directement.')
  return
 }
 $('#results').innerHTML=`<div class="listHeading"><h2 aria-live="polite">${list.length} ${t(list.length===1?'promoção|offer|offre':'promoções|offers|offres')}</h2>${filters.some(Boolean)?act('reset',reset,'','under'):''}</div><div class="cards offers">${list.map(i=>offerCard(offers[i])).join('')}</div>`
}
function offerPage(i){
 const o=offers[i]
 const list=items=>(items||[]).map(x=>'<li>'+safe(x)+'</li>').join('')
 const body=(o.details||[]).filter(p=>p.text).map(p=>/^h[1-6]$/.test(p.style)?'<h3>'+safe(p.text)+'</h3>':'<p>'+safe(p.text)+'</p>').join('')
 return `<div class="wrap listing">${link('promocoes','Todas as promoções|All offers|Toutes les offres')}<div class="splitview">
 <div class="gallery"><img id="large" src="${safe(o.heroImage)}" alt="${safe(o.title)}"></div>
 <div class="booking"><div class="kicker">${safe(o.location||'')}</div><h1>${safe(o.title)}</h1>${o.subtitle&&safe(o.subtitle.trim())!==terms(o)?'<p>'+safe(o.subtitle)+'</p>':''}<div class="fare">${fare(o)}</div>
 <p class="terms">${terms(o)}</p>${o.validUntil?'<p>'+t('Reservar até|Book by|Réserver avant le')+' '+safe(o.validUntil.split('-').reverse().join('/'))+'</p>':''}
 <div class="row"><button class="btn" data-do="dealquote" data-id="${i}">${t(quote)}</button><a class="under" href="${whats()}%20${encodeURIComponent(o.title+' · '+location.origin+urlForOffer(o))}" ${external}>WhatsApp</a></div></div></div>
 <div class="columns"><div>${body}</div><div><ul>${list(o.highlights)}</ul>${o.inclusions?.length?'<h2>'+t('Incluído|Included|Inclus')+'</h2><ul>'+list(o.inclusions)+'</ul>':''}</div></div>${link('seguros',insuranceName)}</div>`
}
function paintOffers(){
 stopBanner()
 if($('#featured')){$('#featured').innerHTML=highlights();return}
 if(current!=='promocoes')return
 const slug=new URLSearchParams(location.search).get('oferta')
 const i=activeOffers().find(k=>offers[k].slug===slug)
 if(i!=null){
   $('main').innerHTML=offerPage(i)
   document.title=offers[i].title+' · Travel Frontiers'
   return
 }
 $('main').innerHTML=cataloguePage()
 filterOffers()
 if(slug)$('#results').insertAdjacentHTML('afterbegin','<p role="status">'+t('Esta promoção já não está disponível.|This offer is no longer available.|Cette offre n’est plus disponible.')+'</p>')
}
let lastLoad=0,busyFeed=false,refreshTimer
async function refreshFeed(){
 if(busyFeed)return
 busyFeed=true
 const before=JSON.stringify(offers), failure=failedFeed
 try{
  const res=await fetch(endpoint+'?lang='+langs[lang],{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(7000)})
  if(!res.ok)throw Error()
  const items=(await res.json()).offers
  offers=promotionSelection.select(items.filter(o=>/^https:\/\/cdn\.sanity\.io\/images\//.test(o.heroImage)&&/^[\w-]+$/.test(o.slug)&&!JSON.stringify(o).match(/gu[p]i\s*travel|12[6]67/i)),langs[lang]).map(localiseOffer)
  failedFeed=false
 }catch{offers=[];failedFeed=true}
 busyFeed=false
 if(!lastLoad||before!==JSON.stringify(offers)||failure!==failedFeed){
   filters.fill(0);paintOffers()
 }
 lastLoad=Date.now()
 clearTimeout(refreshTimer)
 refreshTimer=setTimeout(()=>{if(!document.hidden)refreshFeed()},Math.min(300000,promotionSelection.rollover()+20))
}
