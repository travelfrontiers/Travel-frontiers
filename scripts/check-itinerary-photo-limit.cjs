const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const source = fs.readFileSync("src/lib/itinerary-images.ts", "utf8");
const {outputText} = ts.transpileModule(source, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
});
const moduleShim = {exports: {}};
let photo = fs.readFileSync("public/itinerary-covers/yangshuo-li-river.jpg");
const calls = [];
const unavailable = new Set();
const mockedFetch = async href => {
    const url = new URL(href);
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
new Function("exports","module","require","fetch",outputText)(moduleShim.exports,moduleShim, key => {
    assert.equal(key,"./studio-request");
    return {readBounded:async (body, limit) => {
        const buffer = Buffer.from(await new Response(body).arrayBuffer());
        assert.ok(buffer.length <= limit);
        return buffer;
    }};
}, mockedFetch);

(async () => {
    const {loadItineraryPhotos} = moduleShim.exports;
    const days = Array.from({length:24}, (_, index)=>"Miradouro "+(index+1));
    const withCover = await loadItineraryPhotos("Rio Li", days);
    assert.equal(withCover[0].location,"Rio Li");
    assert.ok(withCover.filter(Boolean).reduce((size,p)=>size+p.buffer.length,0)<=2700*1024);
    assert.equal(withCover.filter(Boolean).length,15);
    photo=photo.subarray(0,80000);
    assert.equal(calls.length,25);
    assert.ok(withCover[1] && withCover.at(-1), "sample the whole itinerary, not only the first days");
    calls.length=0;
    const withoutSearchCover = await loadItineraryPhotos("", days);
    assert.equal(withoutSearchCover[0],null);
    assert.equal(withoutSearchCover.filter(Boolean).length,24);
    assert.equal(calls.length,24);
    const duplicate = await loadItineraryPhotos("Rio Li", ["Miradouro 1", "miradouro 1", "Rio Li", ""]);
    assert.equal(duplicate.filter(Boolean).length,2);
    calls.length=0;
    const punctuation = await loadItineraryPhotos("Tokyo Tower, Tokyo", ["Kiyomizu-dera, Kyoto", "Sensō-ji，Tokyo", ""]);
    assert.deepEqual(calls,["Tokyo Tower Tokyo","Kiyomizu-dera Kyoto","Sensō-ji Tokyo"]);
    assert.equal(punctuation.filter(Boolean).length,3);
    assert.equal(punctuation.at(-1),null);
    calls.length=0;
    unavailable.add("Miradouro 1");
    unavailable.add("Miradouro 24");
    const filled = await loadItineraryPhotos("Rio Li", days);
    assert.equal(filled.filter(Boolean).length,23,"skip unavailable photos");
    assert.equal(calls.length,25);
    assert.equal(new Set(calls).size,calls.length);
    assert.equal(filled[1],null);
    assert.equal(filled.at(-1),null);
    console.log("Photo selection: 25 slots total, 24 day slots, no duplicate image sources.");
})().catch(error=>{console.error(error);process.exitCode=1;});
