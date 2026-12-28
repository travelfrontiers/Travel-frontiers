const langs=['pt','en','fr']
let lang=0, slide=0, review=0, menu=false, area=0, topic=0, query='', current='', entries=[]
const home=()=>lang?'/'+langs[lang]+'/':'/'
const pathFor=k=>k==='inicio'?home():['sobre','processo','contacto'].includes(k)?home()+'#'+k:home()+k+'/'
const section=()=>current.split('/')[0]
const urlForOffer=o=>pathFor('promocoes')+'?oferta='+encodeURIComponent(o.slug)
const endpoint='https://promo.travelfrontiers.pt/api/website-v2'
const t=s=>s.split('|')[lang]||s.split('|')[0]
const paths={
 globe:'<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.3" ry="9.5"/><path d="M2.5 12h19"/>',
 menu:'<path d="M2 7h20M2 16h20"/>',close:'<path d="m5 5 14 14M19 5 5 19"/>',
 pin:'<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/>',
 left:'<path d="m15 5-7 7 7 7"/>',right:'<path d="m9 5 7 7-7 7"/>',down:'<path d="m6 9 6 6 6-6"/>',
 plus:'<path d="M4 12h16M12 4v16"/>',minus:'<path d="M4 12h16"/>',
 book:'<path d="M2 4.5q5-2 10 1 5-3 10-1v15q-5-2-10 1-5-3-10-1ZM12 5.5v15"/>',
 chat:'<path d="M3 20.8 4 16a9 9 0 1 1 4 4Z"/><path d="M8.2 7.5q-.5 6.4 8.3 8.6l.6-2-2.6-1.2-1.3 1M9 10.9l1.9-1.4-1.2-2.4-1.5.4"/>',
 insta:'<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.3"/><circle cx="17.5" cy="6.8" r=".65"/>',
 compass:'<circle cx="12" cy="12" r="10"/><path d="m16.7 7.3-2.9 6.4-6.5 3 2.9-6.5Z"/>',
 map:'<path d="m2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3ZM9 2v17M15 5v17"/>',
 plane:'<path d="m22 2-8 20-3-9-9-3Z M11 13 22 2"/>',
 tick:'<path d="M4 13l5 5L20 6"/>',
 case:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M9 7V3h6v4M7 7v14M17 7v14"/>'
}
const ic=(k,n=20)=>`<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${paths[k]}</svg>`
const asset=id=>id==='great-wall'?'/img/IMG_7336.webp':`/v2/assets/${id}.webp`
const img=(id,alt='')=>`<img loading="lazy" src="${asset(id)}" alt="${alt}">`
const brand=()=>`<a href="${home()}" class="brand"><img src="${asset('globe')}" alt="">Travel Frontiers</a>`
const quote='Pedir orçamento|Request a quote|Demander un devis'
const nights='noites|nights|nuits'
const nav=[['viagens','As minhas viagens|My travels|Mes voyages'],['sobre','Sobre mim|About me|À propos'],['processo','Como funciona|How it works|Comment ça marche'],['guias','Guias|Guides|Guides']]
const slides=[['kyoto','Quioto, Japão|Kyoto, Japan|Kyoto, Japon'],['amalfi-wide','Costa Amalfitana, Itália|Amalfi Coast, Italy|Côte amalfitaine, Italie'],['iceland-wide','Islândia|Iceland|Islande']]
const reviews=[
['Só podemos estar gratos pelo acompanhamento de excelência dedicado. Faz toda a experiência valer muito mais a pena!|We can only be grateful for the excellent dedicated support. It makes the whole experience so much more worthwhile!|Nous ne pouvons qu’être reconnaissants pour l’excellent soutien dédié. Cela rend toute l’expérience tellement plus enrichissante !','Gil Gaspar','Porto Santo'],
['Adoramos cada momento e já estamos ansiosos para a próxima aventura... Contamos com a sua colaboração!! Obrigada por tornar estas férias especiais!!!|We loved every moment and we are already looking forward to the next adventure... We count on your collaboration!! Thank you for making these holidays special!!!|Nous avons adoré chaque instant et nous avons déjà hâte de vivre la prochaine aventure... Nous comptons sur votre collaboration !! Merci d’avoir rendu ces vacances spéciales !!!','Sandra Bernardo','Tenerife']]
const steps=[
['compass','Conta-me a tua ideia|Tell me your plans|Parle-moi de ton projet','Partilha o destino que tens em mente, as datas e o orçamento. Se ainda estás a decidir, começamos pelas tuas preferências.|Share your destination, dates and budget. If you haven’t decided yet, we can start with the things you enjoy.|Indique ta destination, tes dates et ton budget. Si tu hésites encore, commençons par tes envies.'],
['map','Compara as opções|Compare your options|Compare les options','Pesquiso voos e hotéis e explico-te as diferenças. Recebes o orçamento por email ou WhatsApp e ajustamos o que for preciso.|I research flights and hotels and explain the trade-offs. You get a quote by email or WhatsApp, then we refine it together.|Je compare les vols et les hôtels et t’explique les différences. Tu reçois le devis par e-mail ou WhatsApp, puis nous l’ajustons ensemble.'],
['case','Viaja com apoio|Travel with support|Voyage accompagné','Depois da confirmação, trato das reservas, organizo a documentação e acompanho-te até ao regresso.|After confirmation, I coordinate bookings, organise your documents and stay available until you’re home.|Après confirmation, je coordonne les réservations, prépare tes documents et reste disponible jusqu’à ton retour.']]
const whats=()=>`https://wa.me/351918376604?text=${encodeURIComponent(t('Olá Tiago, gostaria de planear uma viagem.|Hi Tiago, I’d like to plan a trip.|Bonjour Tiago, je souhaite organiser un voyage.'))}`
const external='target="_blank" rel="noopener noreferrer"'
function controls(action){
 return ['left','right'].map((k,i)=>`<button class="round" data-do="${action}" data-id="${i?1:-1}" aria-label="${t(i?'Seguinte|Next|Suivant':'Anterior|Previous|Précédent')}">${ic(k,18)}</button>`).join('')
}
const dealName='Promoções|Offers|Offres'
const insuranceName='Seguros|Insurance|Assurance'
const journeys=['japao','tailandia','marrocos','china','italia','noruega']
const learn='Ver promoção|View offer|Voir l’offre', read='Ler guia|Read guide|Lire le guide', reset='Limpar filtros|Clear filters|Réinitialiser'
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim()
const link=(path,label,cls='under')=>`<a class="${cls}" href="${pathFor(path)}">${t(label)}</a>`
const act=(doWhat,label,id='',cls='btn')=>`<button type="button" class="${cls}" data-action="${doWhat}" data-idx="${id}">${t(label)}</button>`
const safe=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const field=(s,n,opts,val=0)=>`<label>${t(s)}<select name="${n}">${opts.map((a,i)=>a==null?'':`<option value="${i}" ${+val===i?'selected':''}>${t(a)}</option>`).join('')}</select></label>`
const fold=(a,b)=>`<details><summary>${t(a)}${ic('plus')}</summary><p>${t(b)}</p></details>`
const pageTitle=(k,h,p='',extra='')=>`<div class="wrap titlebox"><div class="eyebrow">${t(k)}</div><h1>${t(h)}</h1>${p?`<p>${t(p)}</p>`:''}${extra}</div>`
const altQuote=()=>`<div class="wrap endline"><h2>${t('Outras datas ou outro destino?|Different dates or destination?|D’autres dates ou une autre destination ?')}</h2><button class="btn" data-do="quote">${t(quote)}</button></div>`
const journal='Guias de viagem|Travel guides|Guides de voyage'
const tabs=(list,value,action)=>`<div class="tabs">${list.map((a,i)=>`<button data-action="${action}" data-idx="${i}" aria-pressed="${value===i}">${t(a)}</button>`).join('')}</div>`
paths.search='<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>'
paths.heart='<path d="M12 21 3 12A5.7 5.7 0 0 1 11 4l1 1 1-1a5.7 5.7 0 0 1 8 8Z"/>'
paths.shield='<path d="M12 2c3 2 6 3 9 3 0 8-1 13-9 17C4 18 3 13 3 5q5 0 9-3Z"/><path d="m8 12 3 3 5-6"/>'
paths.file='<path d="M5 2h9l5 5v15H5Z M13 2v6h6M8 13h8M8 17h6"/>'
const askCover='Pedir cotação|Request a quote|Demander un devis'
paths.pause='<path d="M8 5v14M16 5v14" stroke-width="3"/>'
paths.play='<path d="M6 4l13 8-13 8Z" fill="currentColor"/>'
const tripPhotos=['japan','thailand','morocco','great-wall','pic2','tiago']
function tripList(){
 return `${pageTitle('Tiago Ferreira','As minhas <em>viagens</em>|My <em>travels</em>|Mes <em>voyages</em>','Roteiros de exemplo com as escolhas que faria em cada destino.|Sample itineraries and the choices I’d make in each destination.|Exemples de circuits et mes choix pour chaque destination.')}
 <div class="wrap collection">${tabs(['Todos|All|Tous','Ásia|Asia|Asie','Europa|Europe|Europe','África|Africa|Afrique'],area,'area')}
 <div class="cards">${trips.map((a,i)=>area&&area!==[1,1,3,1,2,2][i]?'':`<a class="trip" href="${pathFor('viagens/'+journeys[i])}">${img(tripPhotos[i])}<div><span>${a.n} ${t(nights)}</span><h3>${t(a.name)}</h3><p>${t(a.route)}</p></div></a>`).join('')}</div></div>`
}
function showReview(){
 let [q,n,p]=reviews[review];$('#review').innerHTML=`<blockquote>“${t(q)}”</blockquote><strong>${n}</strong> · ${p}, 2025`
}


function popup(content,wide=false){
 panel.className=wide?'wide':''
 panel.innerHTML=`<button class="close round" data-do="close" aria-label="${t('Fechar|Close|Fermer')}">${ic('close')}</button>${content}`
 if(!panel.open)panel.showModal()
 panel.dispatchEvent(new Event('contentready'))
 panel.scrollTop=0;panel.querySelector('.close').focus({preventScroll:true})
}
function stick(){$('header').classList.toggle('stuck',scrollY>45)}
function toggleMenu(open){
 menu=open;$('.burger').setAttribute('aria-expanded',menu);$('.burger').innerHTML=ic(menu?'close':'menu',23);$('header').classList.toggle('opened',menu)
}
function language(open){$('#options').hidden=!open;$('.languages button').setAttribute('aria-expanded',open)}
function changeSlide(n){
 slide=(slide+n+slides.length)%slides.length
 $('#scene').src=asset(slides[slide][0]);$('.location span').textContent=t(slides[slide][1])
 $('#current').textContent='0'+(slide+1);$('.track div').style.width=(slide+1)/slides.length*100+'%'
}
