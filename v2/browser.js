const $=s=>document.querySelector(s), panel=$('#panel')
lang=langs.indexOf(document.documentElement.lang.split('-')[0])
current=document.body.dataset.view
entries=JSON.parse($('#guide-index')?.textContent||'[]')
const params=new URLSearchParams(location.search)
function changeLanguage(i){
 const path=document.querySelector('link[hreflang="'+['pt-PT','en','fr'][i]+'"]')
 const url=new URL(path.href)
 if(current==='inicio')url.hash=location.hash
 if(current==='promocoes'&&params.has('oferta')){
   // Slugs are language-specific. Use the actual translated link if it exists.
   const offer=offers.find(o=>o.slug===params.get('oferta'))
   if(offer?.alternates?.[langs[i]])url.searchParams.set('oferta',offer.alternates[langs[i]])
 }
 location.assign(url.pathname+url.search+url.hash)
}
function enquiry(index){
 if(current==='promocoes'){
  const id=index??offers.findIndex(o=>o.slug===params.get('oferta'))
  if(activeOffers().includes(id))return RequestForm.open(null,id)
 }
 if(current==='article')return RequestForm.open({destination:JSON.parse($('#forum-guide-data').textContent).destination})
 if(params.get('destination'))return RequestForm.open({destination:params.get('destination').slice(0,240)})
 RequestForm.open(trips[index??journeys.indexOf(current.split('/')[1])])
}
function updateTopics(){
 document.querySelectorAll('#topics button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===topic)))
 $('#archive').innerHTML=archive()
}
document.addEventListener('change',e=>{
 if(e.target.closest('#ofilters')){filters=[...document.querySelectorAll('#ofilters select')].map(x=>Number(x.value));filterOffers()}
})
document.addEventListener('input',e=>{if(e.target.id==='search'){query=e.target.value;updateTopics()}})
document.addEventListener('click',ev=>{
 const el=ev.target.closest('[data-do],[data-action]'),action=el?.dataset.do||el?.dataset.action
 const id=el?.dataset.id!=null?Number(el.dataset.id):el?.dataset.idx!=null?Number(el.dataset.idx):undefined
 if(!ev.target.closest('.languages'))language(false)
 if(menu&&!['menu','lang'].includes(action))toggleMenu(false)
 if(ev.target===panel&&!panel.querySelector('[data-busy]')){
   const r=panel.getBoundingClientRect()
   if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)panel.close()
 }
 if(ev.target.closest('#guideQuote,#ctaButton[href*="/pedido"],[data-request-form-link]')){
  ev.preventDefault();enquiry();return
 }
 switch(action){
 case 'menu':toggleMenu(!menu);break
 case 'lang':language($('#options').hidden);break
 case 'setlang':changeLanguage(id);break
 case 'more':location.assign(pathFor('viagens'));break
 case 'slide':changeSlide(id);break
 case 'review':review=(review+id+reviews.length)%reviews.length;showReview();break
 case 'dealquote':case 'quote':enquiry(id);break
 case 'trip':location.assign(pathFor('viagens/'+journeys[id]));break
 case 'insurance':insuranceRequest();break
 case 'close':panel.close();break
 case 'reset':filters.fill(0);document.querySelectorAll('#ofilters select').forEach(s=>s.selectedIndex=0);filterOffers();break
 case 'clean':query='';$('#search').value='';topic=0;updateTopics();break
 case 'topic':topic=id;updateTopics();break
 case 'area':area=id;$('main').innerHTML=tripList();document.querySelector('[data-action=area][data-idx="'+id+'"]').focus({preventScroll:true});break
 }
})
panel.onclose=()=>{if(!panel.open)panel.replaceChildren()}
window.addEventListener('scroll',stick,{passive:true})
document.addEventListener('keydown',e=>{if(e.key==='Escape'){language(false);if(menu)toggleMenu(false)}})
stick()
if(['inicio','promocoes'].includes(current)){
 refreshFeed()
 const resume=()=>{if(!document.hidden&&Date.now()-lastLoad>30000)refreshFeed()}
 document.addEventListener('visibilitychange',resume)
 window.addEventListener('pageshow',e=>{if(e.persisted)resume()})
}
if(current==='inicio'){
 const sections={home:'inicio',about:'sobre',services:'processo',testimonials:'opinioes',contact:'contacto',gallery:'viagens-home',team:'sobre'}
 const target=sections[location.hash.slice(1)]
 if(target)document.getElementById(target)?.scrollIntoView()
 if(location.hash==='#pedido'||params.has('destination'))enquiry()
}
if(current==='forum'&&langs.includes(params.get('lang'))&&params.get('lang')!==langs[lang])changeLanguage(langs.indexOf(params.get('lang')))

