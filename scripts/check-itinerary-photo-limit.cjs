const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const source = fs.readFileSync("src/lib/itinerary-images.ts", "utf8");
const {outputText} = ts.transpileModule(source, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop:true},
});
const moduleShim = {exports: {}};
const photo = fs.readFileSync("public/itinerary-covers/senado-square.jpg");
const env={};
let pexelsRequests=0;
const calls = [];
const unavailable = new Set();
const mockedFetch = async (href,options) => {
    const url = new URL(href);
    if(url.origin==="https://api.pexels.com"){
        pexelsRequests++;
        assert.equal(options.headers.Authorization,"test");
        assert.ok(!href.includes("test"));
        const image={src:{large2x:"https://images.pexels.com/photos/1234/testing.jpeg"},width:2400,height:1400,photographer:"Photographer",url:"https://www.pexels.com/photo/sunset-in-lisbon-1234/",alt:"Aerial view of Lisbon"};
        if(url.pathname.endsWith("/1234"))return Response.json(image);
        if(url.searchParams.get("query")==="Tokyo")return new Response("",{status:429});
        return Response.json({photos:[{...image,alt:"Portrait of a model in Lisbon"},image]});
    }
    assert.equal(options.headers.Authorization,undefined);
    if(url.origin==="https://images.pexels.com")return new Response(photo,{headers:{"content-type":"image/jpeg"}});
    if (url.origin === "https://commons.wikimedia.org") {
        const query = url.searchParams.get("gsrsearch").replace(/(?: landscape)? filetype:bitmap$/, "");
        calls.push(query);
        if (unavailable.has(query)) return Response.json({query:{pages:[]}});
        assert.equal(url.searchParams.get("gsrlimit"),"8");
        const id = encodeURIComponent(query);
        const width = Number(url.searchParams.get("iiurlwidth"));
        return Response.json({query:{pages:[{index:1,imageinfo:[{
            thumburl:"https://upload.wikimedia.org/"+id+".jpg",
            descriptionurl:"https://commons.wikimedia.org/wiki/File:"+id+".jpg",
            thumbwidth:width,thumbheight:Math.round(width*0.66),extmetadata:{LicenseShortName:{value:"CC0 1.0"}},
        }]}]}});
    }
    assert.equal(url.origin,"https://upload.wikimedia.org");
    return new Response(photo,{headers:{"content-type":"image/jpeg"}});
};
new Function("exports","module","require","fetch","process",outputText)(moduleShim.exports,moduleShim, key => {
    if(key!=="./studio-request")return require(key);
    return {readBounded:async (body, limit) => {
        const buffer = Buffer.from(await new Response(body).arrayBuffer());
        assert.ok(buffer.length <= limit);
        return buffer;
    }};
}, mockedFetch,{env,cwd:process.cwd});

(async () => {
    const {loadItineraryPhotos} = moduleShim.exports;
    const days = Array.from({length:24}, (_, index)=>"Miradouro "+(index+1));
    const withCover = await loadItineraryPhotos("Rio Li", days);
    assert.equal(withCover[0].location,"Rio Li");
    assert.ok(withCover.filter(Boolean).reduce((size,p)=>size+p.buffer.length,0)<=2700*1024);
    assert.equal(withCover.filter(Boolean).length,25);
    assert.ok(photo.length>176*1024&&withCover[1].buffer.length<176*1024,"resize oversized photos");
    assert.equal(calls.length,25);
    assert.ok(withCover[1] && withCover.at(-1), "sample the whole itinerary, not only the first days");
    calls.length=0;
    const withoutSearchCover = await loadItineraryPhotos("", days);
    assert.equal(withoutSearchCover[0],null);
    assert.equal(withoutSearchCover.filter(Boolean).length,24);
    assert.equal(calls.length,0,"recent searches reused");
    const duplicate = await loadItineraryPhotos("Rio Li", ["Miradouro 1", "miradouro 1", "Rio Li", ""]);
    assert.equal(duplicate.filter(Boolean).length,2);
    calls.length=0;
    const punctuation = await loadItineraryPhotos("Tokyo Tower, Tokyo", ["Kiyomizu-dera, Kyoto", "Sensō-ji，Tokyo", ""]);
    assert.deepEqual(calls,["Tokyo Tower Tokyo","Kiyomizu-dera Kyoto","Sensō-ji Tokyo"]);
    assert.equal(punctuation.filter(Boolean).length,3);
    assert.equal(punctuation.at(-1),null);
    calls.length=0;
    unavailable.add("Ponte 1");
    unavailable.add("Ponte 24");
    const filled = await loadItineraryPhotos("Rio Li",days.map(d=>d.replace("Miradouro","Ponte")));
    assert.equal(filled.filter(Boolean).length,23,"skip unavailable photos");
    assert.equal(calls.length,24);
    assert.equal(new Set(calls).size,calls.length);
    assert.equal(filled[1],null);
    assert.equal(filled.at(-1),null);
    env.PEXELS_API_KEY="test";
    const gallery=await moduleShim.exports.photoOptions("Lisbon",false);
    assert.ok(gallery.length>=2);
    const pin=gallery.find(item=>item.author.includes("Pexels")).source;
    assert.ok(gallery.every(i=>i.thumbnail.startsWith("data:image/jpeg;base64,")));
    const [chosen]=await loadItineraryPhotos("Lisbon",[],[pin]);
    assert.equal(chosen.source,pin);
    assert.equal(pexelsRequests,2);
    assert.equal((await loadItineraryPhotos("Tokyo",[]))[0].license,"CC0 1.0");
    assert.equal((await loadItineraryPhotos("Lisbon",[],["https://invalid.invalid/"]))[0],null);
    unavailable.add("Tian Tan Buddha");
    assert.match((await loadItineraryPhotos("Tian Tan Buddha",[]))[0].author,/Béria/);
    console.log("Photo selection: 25 slots total, 24 day slots, no duplicate image sources.");
})().catch(error=>{console.error(error);process.exitCode=1;});
