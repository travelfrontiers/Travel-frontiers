// Run against the built site. All form submissions are intercepted in the browser.
const {chromium}=require('playwright-core')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const origin='https://www.travelfrontiers.pt',root=path.resolve(process.argv[2])
const backend='https://promo.travelfrontiers.pt/api/website-v2'
async function main(){
 const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']})
 const errors=[]
 try{
 for(const lang of ['pt','en','fr']){
  const base=lang==='pt'?'/':'/'+lang+'/'
  const page=await b.newPage({reducedMotion:'reduce'})
  page.setDefaultTimeout(5000)
  page.on('pageerror',err=>{errors.push(err.message);console.error(err.stack?.slice(0,350))})
  const payloads=[],external=[]
  page.on('request',req=>{if(/googletagmanager|tars-file/.test(req.url()))external.push(req.url())})
  let mode='full'
  const make=(slug,extra={})=>({slug,title:'Oferta '+slug,location:'Porto',price:625,language:lang,
   heroImage:'https://cdn.sanity.io/images/sample.webp',duration:'4 noites',status:'active',_createdAt:'2026-01-01',validUntil:'2099-01-01',...extra})
  await page.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url())
    if(req.url().startsWith(backend)){
      const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'OPTIONS,POST,GET'}
      if(req.method()==='OPTIONS')return r.fulfill({status:204,headers})
      if(req.method()==='POST'){
        payloads.push(req.postDataJSON())
        return r.fulfill({headers,json:{ok:mode!=='reject'},status:mode==='reject'?503:200})
      }
      const offers=mode==='empty'?[]:[make('a',{title:'Escapadinha em Milan',location:'Milan',subtitle:'4 noites',details:[{text:'Viagem para Milan. Hotel Milan Palace.'}]}),make('b'),make('b'),make('c',{status:'archived'}),make('d',{validUntil:'2023-01-01'}),make('e',{language:'nl'})]
      return r.fulfill({headers,json:{offers}})
    }
    if(url.hostname==='cdn.sanity.io')return r.fulfill({path:path.join(root,'v2/assets/kyoto.webp')})
    if(url.origin!==origin)return r.abort()
    const file=path.join(root,url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname)
    if(!file.startsWith(root+'/')||!fs.existsSync(file)){errors.push(url.pathname);return r.abort()}
    return r.fulfill({path:file})
  })
  const visit=async url=>{
   await page.goto(origin+url,{waitUntil:'load'})
   await page.waitForTimeout(100)
   if(await page.locator('#cookieRejectAll').isVisible())await page.click('#cookieRejectAll')
   await page.evaluate(()=>document.fonts.ready)
   assert.equal(await page.locator('h1').count(),1,url)
   const extra=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
   if(extra>2) errors.push(url+' overflow '+extra+' at '+page.viewportSize().width)
  }
  for(const width of [360,390,768,1366]){
    await page.setViewportSize({width,height:844})
    await visit(base)
    assert.equal(await page.locator('#featured .deal').count(),2)
    assert.equal(await page.locator('.photos img:first-child').evaluate(x=>getComputedStyle(x).transform.includes('-1')),true)
    for(const viewport of width===1366?[1366,1899]:[width]){
      await page.setViewportSize({width:viewport,height:844})
      for(const [name,focus] of [['kyoto',null],['amalfi-wide',[.66,.745]],['iceland-wide',[.565,.675]]]){
        const scene=await page.locator('#scene').evaluate(async img=>{
          await img.decode()
          const {width:w,height:h}=img.getBoundingClientRect()
          const x=parseFloat(getComputedStyle(img).objectPosition)/100
          const visible=Math.min(1,w*img.naturalHeight/(h*img.naturalWidth))
          return {path:img.getAttribute('src'),width:img.naturalWidth,ratio:img.naturalWidth/img.naturalHeight,
            left:(1-visible)*x,right:(1-visible)*x+visible}
        })
        assert.equal(scene.path,'/v2/assets/'+name+'.webp')
        assert.ok(scene.width>=1800 && scene.ratio>2 && scene.ratio<2.25)
        if(focus)assert.ok(scene.left<focus[0] && scene.right>focus[1],JSON.stringify({scene,viewport}))
        await page.click('[data-do="slide"][data-id="1"]')
      }
      assert.equal(await page.getAttribute('#scene','src'),'/v2/assets/kyoto.webp')
    }
    await page.setViewportSize({width,height:844})
    if(width===360){
      await page.click('[data-do="menu"]')
      assert.equal(await page.locator('.burger').getAttribute('aria-expanded'),'true')
      await page.click('[data-do="menu"]')
    }
    await visit(base+'seguros/')
    assert.equal(await page.locator('#plusTitle').count(),1)
    // Required visible rows in the original 938 × 1250 portraits, including space around the face.
    const portraits={
      japao:['miyajima',410,1110],tailandia:['bangkok',470,1200],marrocos:['gorge',590,1060],
      china:['wall',520,1245],italia:['venice',520,1185],noruega:['tiago',500,780]
    }
    const visibleRows=async photo=>{
      photo.scrollIntoView({block:'center',behavior:'instant'})
      await Promise.race([photo.decode(),new Promise((_,reject)=>setTimeout(()=>reject(Error(photo.src)),5000))])
      const box=photo.getBoundingClientRect()
      const scale=Math.max(box.width/photo.naturalWidth,box.height/photo.naturalHeight)
      const offset=parseFloat(getComputedStyle(photo).objectPosition.split(' ')[1])/100
      const top=(photo.naturalHeight-box.height/scale)*offset
      const label=photo.nextElementSibling.getBoundingClientRect()
      const textTop=label.top+parseFloat(getComputedStyle(photo.nextElementSibling).paddingTop)
      return {top,bottom:top+box.height/scale,text:top+(textTop-box.top)/scale}
    }
    await visit(base+'viagens/')
    assert.equal(await page.locator('.trip img').count(),6)
    assert.equal(await page.locator('.trip img[src$="/IMG_7336.webp"]').count(),1)
    const card=await page.locator('.trip img[src$="/tiago.webp"]').evaluate(visibleRows)
    assert.ok(card.top<=520 && card.text>=730,JSON.stringify({card,width,lang}))
    for(const [country,[file,start,end]] of Object.entries(portraits)){
      await visit(base+'viagens/'+country+'/')
      const crop=await page.locator('.stops .tip>img[src$="/'+file+'.webp"]').evaluate(visibleRows)
      assert.ok(crop.top<=start && crop.bottom>=end,JSON.stringify({country,crop,width,lang}))
      const banner=page.locator('.tripbanner>img')
      const cover=await banner.evaluate(visibleRows)
      if(country==='noruega'){
        assert.ok(cover.top<=520 && cover.bottom>=730,JSON.stringify({cover,width}))
        if(width<=700)assert.ok(cover.text>=730,JSON.stringify({cover,width}))
      }
      if(country==='china')assert.equal(await banner.getAttribute('src'),'/img/IMG_7336.webp')
    }
    await visit(base+'forum/')
    assert.ok(await page.locator('#archive .guide').count()>=12)
    await visit('/forum/guias/quioto/'+(lang==='pt'?'':lang+'/'))
    assert.ok(await page.locator('#postBody').innerText())
    await visit(base+'promocoes/')
    assert.equal(await page.locator('.offer').count(),2)
    if(width===1366){
      await page.selectOption('#ofilters select[name=limit]','1')
      assert.equal(await page.locator('.offer').count(),0)
      await page.click('#offer-banner [data-action=reset]')
      assert.equal(await page.locator('.offer').count(),2)
      await page.click('#offer-banner .next')
      assert.match(await page.getAttribute('.viewDeal','href'), /oferta=b/)
      await page.click('#offer-banner .previous')
    }
    console.log('Layout',lang,width)
  }
  await page.click('.viewDeal')
  await page.waitForSelector('#large')
  for(const width of [320,390,768,1024,1530,1905,1366]){
    await page.setViewportSize({width,height:844})
    const detail=await page.locator('#large').evaluate(async image=>{
      await image.decode()
      const box=image.getBoundingClientRect()
      const title=document.querySelector('.booking h1').getBoundingClientRect()
      const bar=document.querySelector('header').getBoundingClientRect()
      return {fit:getComputedStyle(image).objectFit,scale:visualViewport.scale,
        overflow:document.documentElement.scrollWidth-innerWidth,
        header:bar.height,right:Math.max(box.right,title.right),aligned:box.right<=title.left+1}
    })
    assert.equal(detail.fit,'contain')
    assert.ok(detail.overflow<=1 && detail.scale===1 && detail.right<=width,JSON.stringify({width,detail}))
    if(width>1080)assert.ok(detail.header<=81 && detail.aligned,JSON.stringify({width,detail}))
  }
  const city=lang==='pt'?'Milão':'Milan'
  await page.waitForSelector('[data-do="dealquote"]')
  assert.equal(await page.locator('h1').innerText(),'Escapadinha em '+city)
  assert.ok((await page.locator('main').innerText()).includes('Viagem para '+city+'. Hotel Milan Palace.'))
  assert.equal(await page.locator('.booking').getByText('4 noites',{exact:true}).count(),1)
  await page.click('[data-do="dealquote"]')
  assert.equal(await page.inputValue('[name=destination]'),city)
  await page.check('[name=date_flexible]')
  await page.fill('[name=travel_period]','Outubro 2028')
  await page.selectOption('[name=children_count]','1')
  await page.selectOption('[name=child_age_1]','7')
  await page.selectOption('[name=budget]','500_1000')
  await page.click('#panel button[type=submit]')
  await page.fill('#panel [name=full_name]','Teste Local')
  await page.fill('#panel [name=email]','test@example.invalid')
  await page.check('[name=consent_privacy]')
  await page.click('[data-do=back]')
  assert.equal(await page.inputValue('[name=child_age_1]'),'7')
  await page.click('#panel button[type=submit]')
  mode='reject'
  await page.click('#panel button[type=submit]')
  await page.waitForSelector('#feedback:not([hidden])')
  mode='full'
  await page.click('#panel button[type=submit]')
  await page.waitForSelector('#panel form',{state:'detached'})
  assert.equal(payloads.length,2)
  assert.equal(payloads[1].language,lang)
  assert.deepEqual(payloads[1].children_ages,[7])
  assert.match(payloads[1].notes,/Promoção a/)
  await visit(base+'seguros/')
  await page.click('[data-action=insurance]')
  await page.selectOption('[name=plan]','1')
  for(const [name,value] of Object.entries({start:'2098-01-01',end:'2098-01-10',place:'Portugal',email:'insurance@example.invalid',full_name:'Teste Local'}))
    await page.fill('#panel [name='+name+']',value)
  await page.check('#panel [name=privacy]')
  await page.click('#panel button[type=submit]')
  await page.waitForSelector('#panel form',{state:'detached'})
  assert.equal(payloads.at(-1).travel_style,'Seguro Plus')
  await visit(base+'viagens/japao/')
  await page.click('main [data-do=quote]')
  assert.ok(await page.inputValue('[name=destination]'))
  await visit('/forum/guias/quioto/'+(lang==='pt'?'':lang+'/'))
  await page.click('#guideQuote')
  assert.ok(await page.inputValue('[name=destination]'))
  mode='empty'
  await visit(base+'promocoes/')
  assert.equal(await page.locator('.offer').count(),0)
  assert.equal(await page.locator('#offer-banner [data-do=quote]').count(),1)
  assert.deepEqual(external,[])
  await visit(base)
  await page.click('#reviewCookies')
  assert.ok(await page.isVisible('#cookieModal'))
  await page.check('#analytics')
  await page.click('#cookieSaveSettings')
  await page.waitForTimeout(100)
  assert.ok(external.some(u=>u.includes('googletagmanager')))
  assert.ok(!external.some(u=>u.includes('tars-file')))
  if(lang==='pt'){
    await page.click('#startChat')
    await page.waitForTimeout(100)
    assert.ok(external.some(u=>u.includes('tars-file')))
  }
  console.log('Checked forms, filters, cover and fallbacks',lang)
  await page.close()
 }
 assert.deepEqual(errors,[])
 }finally{await b.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
