let stopBanner=()=>{}
function genericBanner(filtered){
  const button=filtered?act('reset',reset):`<button class="btn" data-do="quote">${t(quote)}</button>`
  return `<img src="${asset('kyoto')}" alt="">${pageTitle(dealName,
    filtered?'Outras <em>datas?</em>|Other <em>dates?</em>|D’autres <em>dates ?</em>':'Uma viagem <em>à tua medida</em>|A trip <em>tailored to you</em>|Un voyage <em>sur mesure</em>',
    filtered?'Não há promoções para esta combinação.|No offers match these filters.|Aucune offre ne correspond à ces filtres.':'De momento não há promoções disponíveis. Conta-me para onde queres ir.|There are no offers right now. Tell me where you’d like to go.|Aucune offre en ce moment. Dis-moi où tu souhaites aller.',button)}`
}
function mountBanner(indices){
  stopBanner()
  const host=$('#offer-banner')
  if(!host)return
  const ids=indices.slice(0,3)
  if(!ids.length){host.innerHTML=genericBanner(!!activeOffers().length);return}
  const multi=ids.length>1
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)')
  let at=0,paused=motion.matches,timer,hover=false,inView=true,touch
  const prefix=t('Promoções em destaque|Featured offers|Offres du moment')
  host.innerHTML=ids.map((i,n)=>`<img class="bannerScene ${n===0?'shown':''}" src="${safe(offers[i].heroImage)}" fetchpriority="${n===0?'high':'low'}" alt="">`).join('')+
    `<div class="wrap titlebox">
      <div class="eyebrow"></div>
      <div class="bannerCopy" aria-live="off" aria-atomic="true"></div>
      <div class="offerActions"><a class="btn viewDeal">${t(learn)}</a>
      ${multi?`<div class="rotator">
        <button type="button" class="round rotation"></button>
        <button type="button" class="round previous" aria-label="${t('Promoção anterior|Previous offer|Offre précédente')}">${ic('left',18)}</button>
        <span class="meter" aria-hidden="true"><span></span></span>
        <span class="counter"></span>
        <button type="button" class="round next" aria-label="${t('Promoção seguinte|Next offer|Offre suivante')}">${ic('right',18)}</button>
      </div>`:''}</div></div>`
  const copy=host.querySelector('.bannerCopy'),cta=host.querySelector('.viewDeal')
  const images=host.querySelectorAll('.bannerScene')
  const toggle=host.querySelector('.rotation')
  const ctrl=new AbortController(), options={signal:ctrl.signal}
  function schedule(){
    clearTimeout(timer)
    if(!multi||paused||!inView||hover||document.hidden||panel.open||document.activeElement===cta)return
    timer=setTimeout(()=>show(at+1),7000)
  }
  function show(n){
    at=(n+ids.length)%ids.length
    const index=ids[at],o=offers[index]
    images.forEach((im,k)=>im.classList.toggle('shown',at===k))
    host.querySelector('.eyebrow').textContent=t(dealName)+' · '+(o.location||o.title)
    copy.innerHTML=`<h1>${safe(o.title)}</h1><p>${terms(o)}</p><div class="fare">${fare(o)}</div>`
    cta.href=urlForOffer(o)
    cta.setAttribute('aria-label',t(learn)+' · '+o.title)
    if(multi){
      host.querySelector('.counter').textContent=(at+1)+' / '+ids.length
      host.querySelector('.meter span').style.width=((at+1)/ids.length*100)+'%'
    }
    schedule()
  }
  function syncPlay(){
    const label=t(paused?'Retomar rotação|Resume rotation|Reprendre le défilement':'Pausar rotação|Pause rotation|Suspendre le défilement')
    toggle.setAttribute('aria-label',label)
    toggle.title=label
    toggle.innerHTML=ic(paused?'play':'pause',17)
    copy.setAttribute('aria-live',paused?'polite':'off')
    schedule()
  }
  function move(delta){show(at+delta)}
  let observer,modal
  if(multi){
    host.setAttribute('aria-label',prefix)
    toggle.onclick=()=>{paused=!paused;hover=false;syncPlay()}
    host.querySelector('.previous').onclick=()=>move(-1)
    host.querySelector('.next').onclick=()=>move(1)
    host.addEventListener('keydown',e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowRight'?1:-1)}
    },options)
    cta.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'){hover=true;schedule()}},options)
    cta.addEventListener('pointerleave',()=>{hover=false;schedule()},options)
    host.addEventListener('focusin',schedule,options)
    host.addEventListener('focusout',()=>queueMicrotask(()=>{if(!ctrl.signal.aborted)schedule()}),options)
    host.addEventListener('touchstart',e=>{touch=e.touches.length===1?e.touches[0]:null;clearTimeout(timer)},options)
    host.addEventListener('touchend',e=>{
      const end=e.changedTouches[0]
      if(touch&&Math.abs(end.clientX-touch.clientX)>50&&Math.abs(end.clientY-touch.clientY)<40)move(end.clientX<touch.clientX?1:-1)
      touch=null;schedule()
    },options)
    host.addEventListener('touchcancel',schedule,options)
    document.addEventListener('visibilitychange',schedule,options)
    motion.addEventListener('change',()=>{paused=motion.matches;syncPlay()},options)
    observer=new IntersectionObserver(([entry])=>{if(!ctrl.signal.aborted){inView=entry.isIntersecting;schedule()}})
    observer.observe(host)
    modal=new MutationObserver(schedule)
    modal.observe(panel,{attributes:true,attributeFilter:['open']})
    syncPlay()
  }
  stopBanner=()=>{ctrl.abort();clearTimeout(timer);observer?.disconnect();modal?.disconnect();stopBanner=()=>{}}
  show(0)
}
