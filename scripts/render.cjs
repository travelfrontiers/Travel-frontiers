const domain='https://www.travelfrontiers.pt'
const locales=['pt-PT','en','fr']
const json=value=>JSON.stringify(value).replaceAll('<','\\u003c')
const style=['style','edition','request','integration'].map(name=>'<link rel="stylesheet" href="'+versionedUrl('v2/'+name+'.css')+'">').join('\n')
const scripts='<script src="'+versionedUrl('v2/app.js')+'" defer></script><script src="'+versionedUrl('privacy.js')+'" defer></script>'
const pages=['inicio','promocoes','forum','viagens',...journeys.map(j=>'viagens/'+j),'seguros']
const folder=(i,page)=>(i?'/'+langs[i]+'/':'/')+(page==='inicio'?'':page+'/')
const pageName=()=>current==='inicio'?t('Viagens à medida com Tiago Ferreira|Tailor-made trips with Tiago Ferreira|Voyages sur mesure avec Tiago Ferreira'):current==='forum'?t(journal):current==='promocoes'?t(dealName):current==='seguros'?t('Seguro de viagem · Normal e Plus|Travel insurance · Normal and Plus|Assurance voyage · Normal et Plus'):current==='viagens'?t(nav[0][1]):t('Roteiro|Itinerary|Itinéraire')+' · '+t(trips[journeys.indexOf(current.split('/')[1])].name)
function head(){
 const title=safe(pageName())+' | Travel Frontiers', canonical=domain+pathFor(current)
 const description=safe(current==='seguros'?t('Compara as modalidades Normal e Plus e pede uma cotação para a tua viagem.|Compare Normal and Plus and request a travel insurance quote.|Compare les formules Normal et Plus et demande un devis.'):current==='forum'?t('Guias, dicas e roteiros de Tiago Ferreira para planeares a tua viagem.|Guides, itineraries and tips from Tiago Ferreira for your trip.|Guides et itinéraires de Tiago Ferreira pour préparer ton voyage.'):pageName()+' · '+t('Planeio viagens à medida na Ásia e no resto do mundo. Pede um orçamento para as tuas datas.|I plan tailor-made journeys across Asia and the rest of the world. Request a quote for your dates.|Je prépare des voyages sur mesure en Asie et dans le monde entier. Demande un devis pour tes dates.'))
 return `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
 <meta name="referrer" content="strict-origin-when-cross-origin">
 <meta http-equiv="Content-Security-Policy" content="base-uri 'self'; object-src 'none'; script-src 'self' https://www.googletagmanager.com https://www.google-analytics.com https://tars-file-upload.s3.amazonaws.com https://*.hellotars.com https://*.tars.com">
 <title>${title}</title><meta name="description" content="${description}">
 <link rel="canonical" href="${canonical}">
 ${locales.map((l,i)=>'<link rel="alternate" hreflang="'+l+'" href="'+domain+folder(i,current)+'">').join('\n')}
 <link rel="alternate" hreflang="x-default" href="${domain+folder(0,current)}">
 <meta property="og:url" content="${canonical}"><meta property="og:title" content="${title}">
 <meta property="og:description" content="${description}"><meta property="og:type" content="website">
 <meta property="og:image" content="${domain}/img/og-image.webp"><meta name="twitter:card" content="summary_large_image">
 <link rel="icon" href="/favicon.ico"><meta name="theme-color" content="#1c1c1c">
 ${current==='inicio'?'<link rel="preload" href="/v2/assets/kyoto.webp" as="image" fetchpriority="high"><script type="application/ld+json">'+json({'@context':'https://schema.org','@type':'TravelAgency',name:'Travel Frontiers',url:domain+'/',logo:domain+'/img/TF_MINI.webp',telephone:'+351918376604',email:'tf.travel.frontiers@gmail.com',sameAs:['https://www.instagram.com/tf.travel.frontiers/']})+'</script>':''}`
}
function pageHtml(){
 const i=journeys.indexOf(current.split('/')[1])
 if(current==='inicio')return homepage()
 if(current==='seguros')return coverPage()
 if(current==='viagens')return tripList()
 if(i>=0)return tripPage(i)
 if(current==='forum')return journalPage()
 return '<section class="banner offer-banner"><img src="'+asset('kyoto')+'" alt="">'+pageTitle('Travel Frontiers',dealName)+'</section>'+altQuote()
}
function documentFor(content,meta,cls=''){
 const {header,footer}=frame()
 const cookiePanel=source('scripts/cookies-'+langs[lang]+'.html')
 const cookies=current==='inicio'?cookiePanel:cookiePanel.split('<div class="tf-chat"')[0]
 return `<!DOCTYPE html>
<html lang="${locales[lang]}" data-palette="carvao">
<head>${meta}
${style}
${scripts}</head>
<body data-view="${current}" class="${current==='inicio'?'':'innerpage'} ${cls}">
<div id="site">${header}
<main id="inicio">${content}</main>
${footer}</div>
<dialog id="panel" aria-labelledby="modalHeading"></dialog>
${current==='forum'?'<script type="application/json" id="guide-index">'+json(entries)+'</script>':''}
${cookies}
</body></html>`
}
function article(raw){
 const meta=raw.split('<head>')[1].split('</head>')[0].replace(/<!-- Fonts -->[\s\S]*/,'')
 const content=raw.match(/<main class="post-container">([\s\S]*?)<\/main>/)[1]
   .replace('<header class="post-header">','<div class="post-header">').replace('</header>','</div>')
   .replace('<footer class="post-footer">','<div class="post-footer">').replace('</footer>','</div>')
   .replace('<nav class="post-breadcrumb"','<div class="post-breadcrumb"').replace('</nav>','</div>')
   .replace(/<a id="breadcrumbBack" href="[^"]+"/,'<a id="breadcrumbBack" href="'+pathFor('forum')+'"')
 return documentFor('<div class="wrap story post-container">'+content+'</div>',meta,'forum-page')
   .replace('<html lang=', '<html data-guide-language="'+langs[lang]+'" lang=')
   .replace('</body>','<script src="'+versionedUrl('forum/script.js')+'" defer></script></body>')
}
for(lang=0;lang<3;lang++){
 const l=langs[lang],field=(p,k)=>p[l==='en'?k:k+'_'+l]||p[k]||''
 entries=data.filter(p=>routes[p.id][l]).map(p=>({
    id:p.id, url:routes[p.id][l], category:p.category||'', title:field(p,'title'), read:field(p,'readTime'),
    destination:p['destination_'+l]||p.destination, excerpt:field(p,'excerpt'), thumbnail:p.thumbnail,
    width:p.width,height:p.height,tags:p.tags||[],trip:/japan|tokyo|quioto/.test(p.id)?0:/amalfitana|sicilia/.test(p.id)?4:-1
 }))
 for(current of pages)write(pathFor(current)+'index.html',documentFor(pageHtml(),head()))
 current='article'
 for(const entry of entries){
   const file=entry.url+'index.html'
   write(file,article(emitted(file)))
 }
}

