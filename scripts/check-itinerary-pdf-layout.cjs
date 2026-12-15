const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
function load(path, mocks = {}) {
    const {outputText} = ts.transpileModule(fs.readFileSync(path,"utf8"),{
        compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
    });
    const mod={exports:{}};
    new Function("exports","require","module",outputText)(mod.exports,key=>mocks[key]??require(key),mod);
    return mod.exports;
}
const guide=load("src/lib/itinerary-guide.ts");
const {createItineraryWord}=load("src/lib/itinerary-word.ts",{"./itinerary-guide":guide});
const destinations=load("src/lib/itinerary-destinations.ts");
const map = load("src/lib/itinerary-route-map.ts", {
        "./itinerary-destinations": destinations,
        "./itinerary-basemap": load("src/lib/itinerary-basemap.ts", {
            "./itinerary-basemap-data": load("src/lib/itinerary-basemap-data.ts"),
        }),
    });
const {createItineraryPdf}=load("src/lib/itinerary-pdf.ts",{"./itinerary-cartography":{cartography:async()=>null},
    "./itinerary-destinations":destinations,"./itinerary-guide":guide,"./itinerary-route-map":map,
});
const cities=["Cantão","Shenzhen","Yangshuo","Guilin","Zhangjiajie","Hong Kong","Macau"];
const days=Array.from({length:15},(_,i)=>({
    number:i+1,date:`2027-04-${String(i+7).padStart(2,"0")}`,base:cities[Math.min(Math.floor(i/2),cities.length-1)],
    title:i===0?"Chegada a Cantão":"Exploração da região",highlight:"Primeiro contacto com a zona.",
    logistics:"Confirma os horários do primeiro transporte, guarda o bilhete e chega cedo.",
    morning:["Passeio junto ao rio — Explora as margens a pé, passando pelas pontes da zona antiga.","Visita ao mercado — Procura as pequenas lojas nas ruas próximas."],
    afternoon:["Miradouro — Vista panorâmica e trilhos acessíveis."],evening:["Passeio depois de jantar — Regressa pelo passeio ribeirinho."],
    alternatives:[],lunch:null,dinner:null,transports:i===0 ? [
        {route:"Voo Lisboa → Hong Kong",departure:"7/04 · 09:00",arrival:"8/04 · 17:40",tips:"Chegada na data local. Horários fictícios para teste."},
    ] : i===7 ? [{route:"Comboio Guilin → Zhangjiajie",departure:"14/04 · 09:29",arrival:"14/04 · 17:30",tips:"Horários de cenário de teste."}] : [],
}));
const plan={title:"Hong Kong e Sul da China",introduction:"Entre cidades e montanhas. Exemplo sem dados de clientes.",route:cities,tips:["Confirma a partida."],days};
async function textFrom(buffer, expectCoverPhoto) {
    const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task=pdfjs.getDocument({data:new Uint8Array(buffer),useSystemFonts:true});
    const pdf=await task.promise;
    if (expectCoverPhoto !== undefined) {
        const targets=await pdf.getDestinations();
        for(const target of ["capa","mapa","indice","reservas","dia1","dia15","guia"])assert.ok(targets.has(target),target);
        const links=await Promise.all(Array.from({length:pdf.numPages},async(_,i)=>(await pdf.getPage(i+1)).getAnnotations()));
        assert.ok(links[0].some(a=>a.dest==="indice"));
        for(const a of links.flat())if(typeof a.dest==="string")assert.ok(targets.has(a.dest),a.dest);
        assert.ok(links.flat().some(a=>a.url?.includes("/maps/dir/")));
        assert.ok(links.flat().some(a=>a.dest==="dia15"));
        assert.ok((await pdf.getOutline()).some(a=>a.title.startsWith("1 · ")));
        const first = await (await pdf.getPage(1)).getOperatorList();
        const count = first.fnArray.filter(op => op === pdfjs.OPS.paintImageXObject).length;
        assert.equal(count, expectCoverPhoto ? 2 : 1, "cover includes the logo and, when available, a landscape photo");
    }
    const pages=[];
    for (let i=1;i<=pdf.numPages;i++) pages.push((await (await pdf.getPage(i)).getTextContent()).items.map(v=>v.str??"").join(" "));
    await task.destroy();
    return pages;
}
(async()=>{
    const photo=process.env.FIXTURE_PHOTO ? {buffer:fs.readFileSync(process.env.FIXTURE_PHOTO),type:"jpg",width:1280,height:790,
        location:"Paisagem representativa",author:"Amostra vectorial",license:"Amostra de teste",source:"https://commons.wikimedia.org/"} : null;
    const images=[photo,...days.map((_,i)=>photo&&i%2===0?{...photo,source:"https://commons.wikimedia.org/?fixture="+i}:null)];
    const stays=[{nome:"Hotel de Teste em Cantão",entrada:"2027-04-07",saida:"2027-04-11"},
        {nome:"Hotel de Teste em Yangshuo",entrada:"2027-04-11",saida:"2027-04-14"}];
    const logo=fs.readFileSync("public/logo.png");
    const pdf=await createItineraryPdf(plan,images,logo,stays,["2027-04-07","2027-04-14"],["paisagem",...days.map(()=> "")]);
    const pages=await textFrom(pdf, true);
    const all=pages.join("\n");
    assert.match(pages[1],/Mapa do circuito/);
    assert.match(pages[1],/Natural Earth/);
    assert.match(pages[1],/em linha reta|em linha recta/);
    assert.ok(pages.slice(2,4).some(page=>page.includes("Etapas da viagem")));
    if (!photo) assert.match(all,/Rio Li, Yangshuo/);
    assert.match(all,/VOO\s+Voo Lisboa.*Hong Kong/);
    assert.match(all,/HOTEL · CHECK-IN\s+Hotel de Teste em Cantão/);
    assert.match(all,/HOTEL · CHECK-OUT/);
    assert.match(all,/Comboio Guilin.*Zhangjiajie/);
    assert.ok(pdf.length<4*1024*1024);
    if(photo) assert.match(all,/Paisagem representativa · Ver fotografia/);
    if(process.env.FIXTURE_OUT) fs.writeFileSync(process.env.FIXTURE_OUT,pdf);
    const tavira={...plan,title:"Tavira",route:Array(4).fill("Tavira"),days:days.slice(0,4).map((d,i)=>({
        ...d,base:"Tavira",title:"Centro histórico",morning:["Ponte Romana"],afternoon:["Castelo de Tavira"],evening:[],transports:[],
        excursions:i===1?["Tavira"]:[]
    }))};
    const single=await textFrom(await createItineraryPdf(tavira,[],logo,[],[]));
    assert.match(single[1],/Abrir no Google Maps/);
    assert.match(single[1],/Ponte Romana/);
    assert.equal((single[1].match(/Ponte Romana/g)||[]).length,1);
    assert.doesNotMatch(single[1],/Mapa do circuito|Comboio|Natural Earth|Voo|Barco/);
    const duplicate=["Tavira","TAVIRA","Tavira centro","Tavira"].map((label,i)=>({label,geo:{lat:37.127,lon:-7.649},excursion:i===2}));
    assert.equal(map.mapMarkers(duplicate).length,1);
    assert.equal(map.mapMarkers(duplicate)[0].edges.length,0);
    const points=[{name:"Praça",day:1},{name:"Museu",day:2}];
    const sample={metresPerPoint:4,labels:[{name:"Praça",kind:"poi:bus",x:20,y:90},{name:"Praça",kind:"transportation_name",x:34,y:40},
        {name:"Museu",kind:"poi:museum",x:130,y:60},{name:"Museu",kind:"poi:museum",x:190,y:60}]};
    const locations=map.localVisits("Tavira",points,sample);
    assert.equal(locations[0].point.x,34);
    assert.equal(locations[1].point,undefined);
    const synonyms=["Lantau","Ilha de Lantau","Lantau Island"];
    for(const name of synonyms) {
        const [stop]=destinations.resolveItineraryStops([name]);
        assert.deepEqual(stop.geo,{lat:22.26137,lon:113.94072});
    }
    const islandPlan={...plan,route:[...cities.slice(0,-1),...synonyms,"Macau"]};
    const original=structuredClone(islandPlan);
    for(const pins of ["","Ilha de Lantau | 22.26137, 113.94072"]) {
        const islandPages=await textFrom(await createItineraryPdf(islandPlan,[],logo,stays,[],[],pins));
        assert.match(islandPages[1],/Mapa do circuito/);
        assert.equal((islandPages[0].match(/Lantau/g)||[]).length,1);
        assert.match(islandPages[1],/Ilha de Lantau/);
        assert.doesNotMatch(islandPages.join(" "),/Lantau Island/);
    }
    const doc=await createItineraryWord(islandPlan,[],logo,stays,[]);
    const {value}=await require("mammoth").extractRawText({buffer:doc});
    assert.equal((value.match(/Ilha de Lantau/g)||[]).length,1);
    assert.deepEqual(islandPlan,original);
    assert.deepEqual(guide.guideRoute(["Lantau, Lantau Island","Macau","Lantau (Hong Kong)"]),["Ilha de Lantau","Macau"]);
    assert.deepEqual(guide.guideRoute(["Hong Kong","Lantau, Hong Kong","Hong Kong"]),["Hong Kong","Ilha de Lantau","Hong Kong"]);
    assert.deepEqual(destinations.resolveItineraryStops(["Ilha de Lantau"],"Lantau Island | 22.25, 113.91")[0].geo,{lat:22.25,lon:113.91});
    console.log("Lantau aliases, PDF cover and map, existing manual pins, Word and unchanged draft passed.");
    const trip={...plan,route:["Hong Kong","Wan Chai","Lantau","Cantão","Macau"],
      mapVisits:[{kind:"excursion",base:"Cantão",place:"Shenzen"}],
      days:["Cantão","Hong Kong","Ilha de Lantau","Macau","Hong Kong"].map((base,i)=>({
        ...days[i],title:"Visita a "+base,base,transports:[[],[{route:"Comboio Cantão para Hong Kong",departure:"",arrival:"",tips:""}],[],
          ["Hong Kong para Macau","Macau para Hong Kong"].map(v=>({route:"Ferry "+v,departure:"",arrival:"",tips:""})),[]][i]}))};
    const lodgings=[{nome:"Hotel",entrada:trip.days[1].date,saida:trip.days[4].date}];
    const movements=guide.mapLegs(trip,lodgings);
    const markers=map.mapMarkers(destinations.resolveItineraryStops(movements.map(m=>m.label)).map((stop,i)=>({...stop,...movements[i]})));
    assert.deepEqual(markers.map(m=>[m.label,m.code]),[["Cantão","1"],["Hong Kong","2"],["Macau","A"],["Shenzhen","B"]]);
    assert.deepEqual(markers[1].areas,["Ilha de Lantau","Wan Chai"]);
    assert.ok(markers[1].edges.every(e=>!e.excursion));
    for(const m of markers.slice(2))assert.ok(m.edges.length===1&&m.edges[0].excursion);
    assert.deepEqual(destinations.resolveItineraryStops(["Shenzen"])[0].geo,destinations.resolveItineraryStops(["Shenzhen"])[0].geo);
    const overview=(await textFrom(await createItineraryPdf(trip,[],logo,lodgings,[])))[1];
    for(const text of ["Shenzhen","Ilha de Lantau","Wan Chai","Macau","Excursão","Comboio","Data a definir"])assert.ok(overview.includes(text),text);
    const japanRoute=["Osaka","Nara","Hiroshima","Miyajima","Kyoto","Uji","Tokyo","Kamakura"];
    const japan = await createItineraryPdf({...plan,route:japanRoute},[],logo,[],[],[]);
    const mapped=await textFrom(japan);
    assert.match(mapped[1],/Mapa do circuito/);
    assert.match(mapped[1],/Natural Earth/);
    assert.doesNotMatch(mapped[1],/Esquema do circuito/);
    for(const place of japanRoute) assert.ok(mapped[1].includes(place),place);
    if(process.env.JAPAN_MAP_OUT) fs.writeFileSync(process.env.JAPAN_MAP_OUT,japan);
    const missing=await textFrom(await createItineraryPdf({...plan,route:["Cantão","Aldeia sem coordenadas"]},[],logo,[],[],[]));
    assert.match(missing.join(" "),/Sem posição confirmada no mapa.*Aldeia sem coordenadas/);
    const cjk=await textFrom(await createItineraryPdf({...plan,title:"東京 · 香港 · 서울",days:[{...days[0],morning:["天安门 — Praça", "京都 — Templo"],dinner:{nome:"炳胜品味",porque:"Jantar",morada:"广州",preco:"",maps:""}}]},[],logo,[],[],[]));
    for(const word of ["東京","香港","서울","天安门","京都","炳胜品味"])assert.ok(cjk.join(" ").includes(word),word);
    const manual=await createItineraryPdf({...plan,route:["Osaka","Aldeia sem coordenadas"]},[],logo,[],[],[],"Aldeia sem coordenadas | 34.1, 135.2");
    assert.match((await textFrom(manual))[1],/Mapa do circuito/);
    const global = await textFrom(await createItineraryPdf({...plan,route:["Lisboa","Tóquio"]},[],logo,[],[],[]));
    assert.match(global[1],/Natural Earth/);
    assert.match(global[1],/Tóquio/);
    assert.ok(destinations.resolveItineraryStops(["Bordeaux","Saint-Malo"]).every(p=>p.geo.lat>40));
    assert.ok(destinations.resolveItineraryStops(["Fukuoka","Auckland"]).every(p=>p.geo.lon>100));
    assert.equal(destinations.resolveItineraryStops(["Lisboa"]).length,1);
    console.log("PDF layout: cover, hotel/flight labels, mandatory geographic map, Japan and manual coordinates passed.");
})().catch(error=>{console.error(error);process.exitCode=1;});

async function testVersions(){
    const saved=new Map(),requests=[];let invalid=false;
    const {version}=load("src/lib/itinerary-translation.ts",{
        "./itinerary-source":{privateTranslation:async(id,lang,data)=>{
            if(data)saved.set(id+lang,data);
            return JSON.parse(saved.get(id+lang)??"null");
        }},
        "./gemini":{generateText:async prompt=>{
            const texts=JSON.parse(prompt.split("\n").at(-1));
            requests.push(Object.values(texts));
            assert.doesNotMatch(prompt,/private\.invalid|09:29|Filipa e Francisco/);
            const phrases={"GUIA DE VIAGEM":"TRAVEL GUIDE","Guia de viagem":"Travel guide","A viagem num relance":"Trip overview","Mapa do circuito":"Route map","Manhã":"Morning","MANHÃ":"MORNING","Dias":"Days","Etapas da viagem":"Travel stages","Dia":"Day","DIA":"DAY","DIAS":"DAYS","Antes de partir":"Before departure","Bilhetes e reservas":"Tickets"};
            return JSON.stringify(Object.fromEntries(Object.entries(texts).map(([id,t])=>[id,invalid?"Bad 123":phrases[t]??"EN "+t])));
        }}
    });
    const data={itinerary:{...plan,title:"Viagem · Filipa e Francisco",days:days.slice(0,3)},photoQueries:["cover","A","B","C"],transitDates:[],stays:[]};
    data.itinerary.days=structuredClone(data.itinerary.days);
    data.itinerary.days[0].tickets="https://private.invalid/a";
    data.itinerary.days[0].morning=["Museu — Abre às 09:29"];
    const before=structuredClone(data);
    let status=await version("id","en",data,"translate");
    assert.ok(status.done<status.total);
    await assert.rejects(version("id","en",data,"export"),/Atualiza/);
    for(let i=0;i<5&&status.done<status.total;i++)status=await version("id","en",data,"translate");
    const count=requests.length;
    const {draft,T}=await version("id","en",data,"export");
    assert.equal(requests.length,count);
    assert.deepEqual(data,before);
    assert.equal(draft.itinerary.days[0].morning[0],"EN Museu — Abre às 09:29");
    assert.equal(draft.itinerary.days[0].tickets,data.itinerary.days[0].tickets);
    assert.deepEqual(draft.photoQueries,before.photoQueries);
    const logo=fs.readFileSync("public/logo.png");
    const pdf=await createItineraryPdf(draft.itinerary,[],logo,[],[],[],undefined,"en",T,data.itinerary);
    const pages=await textFrom(pdf);
    assert.match(pages[0],/TRAVEL GUIDE/);
    assert.match(pages[1],/Route map/);
    assert.match(pages.join(" "),/MORNING/);
    const word=await createItineraryWord(draft.itinerary,[],logo,[],[],"en",T,data.itinerary);
    const {value}=await require("mammoth").extractRawText({buffer:word});
    assert.match(value,/TRAVEL GUIDE/);assert.match(value,/Morning/);
    const {mobileGuide}=load("src/lib/itinerary-mobile.ts",{"./itinerary-guide":guide});
    const html=mobileGuide(draft,[],"en",T,data.itinerary);
    assert.match(html,/lang="en"/);assert.match(html,/Travel guide/);
    assert.ok(html.includes(guide.mapLink("Museu",days[0].base).replaceAll("&","&amp;")));
    assert.equal(requests.length,count);
    data.itinerary.days[0].title="Uma nova visita";
    await version("id","en",data,"translate");
    assert.deepEqual(requests.at(-1),["Uma nova visita"]);
    assert.equal((await version("id","fr",data,"inspect")).done,0);
    const originals=["Comboio às 09:29","Voo AY0099 — Chegada","Visita https://private.invalid/a"];
    data.itinerary.days[0].morning.push(...originals);
    const pending=await version("id","en",data,"inspect");
    assert.equal(pending.total-pending.done,3);
    const cache=saved.get("iden");
    invalid=true;
    await assert.rejects(version("id","en",data,"translate"),/validação/);
    assert.equal(saved.get("iden"),cache);
    assert.deepEqual(requests.at(-1),["Comboio às","Voo","Chegada","Visita"]);
    const key=pending.pending[0].key;
    const manual=values=>version("id","en",data,"translate",{key,values});
    const calls=requests.length;
    for(const bad of [[],["Train at 09:15"],["https://example.com"],["A","B"]])await assert.rejects(manual(bad));
    const partial=await manual(["Train at"]);
    assert.equal(partial.done,pending.done+1);
    await assert.rejects(manual(["Overwrite"]));
    assert.equal(requests.length,calls);
    invalid=false;
    await version("id","en",data,"translate");
    assert.deepEqual(requests.at(-1),["Voo","Chegada","Visita"]);
    const complete=await version("id","en",data,"export");
    assert.deepEqual(originals.map(complete.T),["Train at 09:29","EN Voo AY0099 — EN Chegada","EN Visita https://private.invalid/a"]);
    assert.deepEqual(data.itinerary.days[0].morning.slice(-3),originals);
    console.log("Language versions: resumed batches, no generation during export, original and links preserved, PDF/Word/HTML and targeted update passed.");
}
testVersions().catch(error=>{console.error(error);process.exitCode=1;});
