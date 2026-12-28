// Render static HTML in the three languages. The browser only adds interactions.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const root=path.resolve(__dirname,'..'), out=path.resolve(process.argv[2])
const read=file=>fs.readFileSync(file,'utf8')
const source=file=>read(path.join(root,file))
const emitted=file=>read(path.join(out,file))
const write=(file,data)=>{const dest=path.join(out,file);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,data)}
const modules=['trips','common','journal','selection','banner','catalogue','request','insurance','browser']
const client=modules.map(m=>source('v2/'+m+'.js')).join('\n;\n')
write('v2/app.js','(()=>{\n"use strict";\n'+client+'\n})();\n')
const {createHash}=require('node:crypto')
const assetUrls=new Map()
function versionedUrl(file){
 if(!assetUrls.has(file)){
   const version=createHash('sha256').update(emitted(file)).digest('hex').slice(0,16)
   assetUrls.set(file,'/'+file+'?v='+version)
 }
 return assetUrls.get(file)
}
const template=['v2/trips.js','v2/common.js','v2/journal.js','scripts/templates.cjs','scripts/render.cjs'].map(source).join('\n;\n')
const data=JSON.parse(emitted('forum/posts/index.json'))
const routes=JSON.parse(emitted('forum/post.html').match(/<script id="forum-guide-routes" type="application\/json">(.*?)<\/script>/)[1])
vm.runInNewContext(template,{source,emitted,versionedUrl,write,data,routes,console,URL,URLSearchParams},{filename:'v2-static'})

