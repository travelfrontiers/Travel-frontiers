const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

function load(file, mocks = {}, env = {}, network = fetch) {
    const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop:true },
    });
    const module = { exports: {} };
    const imports = name => name in mocks ? mocks[name] : require(name);
    new Function("module", "exports", "require", "process", "fetch", outputText)(
        module, module.exports, imports, { env, cwd: process.cwd }, network,
    );
    return module.exports;
}

(async () => {
    const auth = { studioBearer: request => request.headers.get("authorization")?.slice(7), isAuthorizedStudioUser: async request => request.headers.get("authorization") === "Bearer studio" };
    const controls = load("src/lib/studio-request.ts", { "./crm-api": auth });
    const request = (path, authHeader, body) => new Request("https://site.test/" + path, {
        method: body === undefined ? "GET" : "POST",
        headers: authHeader ? { authorization: authHeader } : {},
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let archived = 0;
    const transaction = {
        patch(id, builder) {
            builder({ ifRevisionId() { return this; }, set(value) {
                assert.equal(value.status, "archived");
                archived++;
            } });
            return this;
        },
        async commit() {},
    };
    const client = {
        withConfig() { return this; },
        fetch: async () => [{ _id: "p1", _rev: "a", language: "pt", validUntil: "2000-01-01" },
            { _id: "p1-en", _rev: "b", language: "en" }, { _id: "drafts.p1-fr", _rev: "c", language: "fr" }],
        transaction: () => transaction,
    };
    const archive = load("src/app/api/expire-promotions/route.ts", {
        "@/lib/crm-api": auth, "@/lib/studio-request": controls,
        "@/lib/promotions": { promotionDay: () => "2026-11-11", promotionGroupId: id => id.replace(/^drafts\./, "").replace(/-(en|fr)$/, "") },
        "@/sanity/client": { writeClient: client },
    }, { CRON_SECRET: "only-scheduled" });
    assert.equal((await archive.GET(new Request("https://site.test/expire", { headers: { "x-vercel-cron": "1" } }))).status, 401);
    assert.equal((await archive.POST(request("expire", "Bearer only-scheduled", {}))).status, 401);
    assert.equal(archived, 0);
    assert.equal((await archive.GET(request("expire", "Bearer only-scheduled"))).status, 200);
    assert.equal(archived, 3);
    assert.equal((await archive.POST(request("expire", "Bearer studio", { id: "p1" }))).status, 200);
    assert.equal(archived, 6);

    let providerCalls = 0;
    const translate = load("src/app/api/translate/route.ts", {
        "@/lib/studio-request": controls,
        "@/lib/gemini": { generateText: async () => { providerCalls++; throw new Error("failure"); } },
    });
    const promotion = { title: "Teste", description: ["Texto"], subtitle: "", location: "", duration: "", highlights: [], inclusions: [] };
    assert.equal((await translate.POST(request("translate", null, promotion))).status, 401);
    assert.equal(providerCalls, 0);
    assert.equal((await translate.POST(request("translate", "Bearer studio", promotion))).status, 502);
    assert.equal(providerCalls, 2);
    assert.equal((await translate.POST(request("translate", "Bearer studio", { ...promotion, description: ["x".repeat(25_000)] }))).status, 413);

    const emptyMeal = { nome: "", porque: "", morada: "", preco: "", localidade: "" };
    const days = Array.from({ length: 15 }, (_, i) => ({
        data: `2030-04-${String(i + 6).padStart(2, "0")}`, titulo_dia: "Visita", tipo: "visita",
        manha: ["Passeio de teste", "Miradouro"], tarde: ["Mercado", "Museu"], noite: ["Passeio noturno"], alternativas: ["Jardim"], sugestao_jantar: emptyMeal,
        sugestao_almoco: { ...emptyMeal, nome: "Café de Teste", morada: "Rua do Exemplo 14", localidade: "Macau" },
        imagem_nome_ingles: "",
    }));
    days[0].transportes = [{ route: "Voo Lisboa a Cantão", departure: "06/04 16:05", arrival: "07/04 18:40", tips: "Confirmar o terminal da ligação." }];
    days[14] = { ...days[14], tipo: "transito", manha: [], tarde: [], noite: [], alternativas: [], logistica: "Chegada e recolha de bagagem." };
    let planMode = "complete";
    const guide = { "./itinerary-guide": load("src/lib/itinerary-guide.ts") };
    const word = load("src/lib/itinerary-word.ts", guide);
    const destinations = load("src/lib/itinerary-destinations.ts");
    const pdf = load("src/lib/itinerary-pdf.ts", { "./itinerary-cartography":{cartography:async()=>null}, ...guide, "./itinerary-destinations": destinations, "./itinerary-route-map": load("src/lib/itinerary-route-map.ts", {
        "./itinerary-destinations": destinations,
        "./itinerary-basemap": load("src/lib/itinerary-basemap.ts", {
            "./itinerary-basemap-data": load("src/lib/itinerary-basemap-data.ts"),
        }),
    }), pdfkit: require("pdfkit") });
    let itineraryForWord;
    let savedDraft;
    const newItineraryRoute = () => load("src/app/api/generate-itinerary/route.ts", {
        "@/lib/itinerary-guide":load("src/lib/itinerary-guide.ts"),"@/lib/itinerary-destinations":load("src/lib/itinerary-destinations.ts"),"@/lib/itinerary-translation":{},"@/lib/itinerary-revise":{},"@/lib/itinerary-quality":{},"@/lib/itinerary-mobile":{},
        "@/lib/studio-request": load("src/lib/studio-request.ts", { "./crm-api": auth }),
        "@/lib/itinerary-source": { sourceExtension: () => "txt", loadPrivateSource: async () => Buffer.from("Viagem fictícia"),
            privateReview:async()=>null,
            privateItineraryDraft: async (_id, value) => value === undefined ? savedDraft ?? null : (savedDraft = JSON.parse(value)) },
        "@/lib/itinerary-images": { loadItineraryPhotos: async () => [] },
        "@/lib/itinerary-pdf": pdf,
        "@/lib/itinerary-draft": load("src/lib/itinerary-draft.ts"),
        "@/lib/itinerary-word": { createItineraryWord: (value, ...args) => { itineraryForWord = value; return word.createItineraryWord(value, ...args); } },
        "@/lib/gemini": { generateText: async (prompt, options) => {
            if (options.schema.properties.resumo) {
                return JSON.stringify({ partida: "2030-04-06", regresso: "2030-04-20", resumo: "Viagem fictícia",
                    dias_transito: ["2030-04-20"], alojamentos: planMode === "wrongStay" ? [{ nome: "Hotel de Teste", entrada: "2030-04-07", saida: "2030-04-10" }] : [{ nome: "Hotel do Circuito", entrada: "2030-04-06", saida: "2030-04-08" }] });
            }
            assert.ok(options.timeoutMs > 20_000);
            assert.match(prompt, /2030-04-06.*2030-04-20/);
            assert.match(prompt, /Mínimo de 5 paragens concretas/);
            if (planMode === "timeout") throw new DOMException("timeout", "AbortError");
            const plan = days.map((day, index) => {
                if (planMode === "thin" && index === 1) return { ...day, tipo: "livre", manha: ["Visita"], tarde: [], noite: [] };
                if (planMode === "wrongStay" && index === 0) return { ...day, logistica: "Check-in no Hotel de Teste." };
                if (planMode === "generic") return { ...day, sugestao_jantar: { ...emptyMeal, nome: index % 2 ? "Restaurante interno do Parque" : "Wulingyuan Village Restaurants" } };
                return day;
            });
            return JSON.stringify({ introducao: "Roteiro", percurso:["Cantão","Macau"], dicas: [], dias: planMode === "partial" ? days.slice(0, -1) : plan });
        } },
    }, {}, async () => Response.json({}));
    let itinerary = newItineraryRoute();
    const generate = format => itinerary.POST(request("generate-itinerary", "Bearer studio", { key: "test.txt", title: "Teste", format }));
    const review = (operation, draft) => itinerary.POST(request("generate-itinerary", "Bearer studio", {
        key: "test.txt", title: "Teste", draftId: "roteiro-teste", operation, draft,
    }));
    assert.deepEqual(await (await review("load")).json(), { draft: null });
    const { draft } = await (await review("generate")).json();
    assert.equal(draft.itinerary.days.length, 15);
    assert.equal(draft.itinerary.days[0].transports[0].arrival, "07/04 18:40");
    draft.itinerary.days[0].title = "Partida revista";
    draft.itinerary.days[0].transports[0].arrival = "07/04 19:10";
    draft.itinerary.days[0].morning = [];
    draft.itinerary.days[0].lunch.maps = "https://maps.app.goo.gl/teste";
    assert.equal((await review("save", draft)).status, 200);
    const reopened = (await (await review("load")).json()).draft;
    assert.equal(reopened.itinerary.days[0].title, "Partida revista");
    assert.equal(reopened.itinerary.days[0].transports[0].arrival, "07/04 19:10");
    assert.deepEqual(reopened.itinerary.days[0].morning, []);
    planMode = "timeout";
    const preview = await review("preview", reopened);
    assert.equal(preview.status, 200);
    assert.match(Buffer.from(await preview.arrayBuffer()).toString("latin1"), /maps.app.goo.gl\/teste/);
    const unresolved = {...reopened, itinerary:{...reopened.itinerary,route:["Cantão","Paragem de Teste Sem Localização"]}};
    const missingMap = await review("preview",unresolved);
    assert.equal(missingMap.status,200);
    assert.match(missingMap.headers.get("content-type"),/application\/pdf/);
    const resolved = {...unresolved,mapCoordinates:"Paragem de Teste Sem Localização | 23.2, 113.1"};
    assert.equal((await review("preview",resolved)).status,200);
    reopened.itinerary.days[0].lunch.maps = "javascript:alert(1)";
    assert.equal((await review("save", reopened)).status, 422);
    assert.equal(savedDraft.itinerary.days[0].lunch.maps, "https://maps.app.goo.gl/teste");
    planMode = "complete";
    itinerary = newItineraryRoute();
    const generated = await generate();
    assert.equal(generated.status, 200);
    assert.equal(itineraryForWord.days[0].morning.length, 2);
    assert.equal(itineraryForWord.days[0].alternatives.length, 1);
    const mapsLink = new URL(itineraryForWord.days[0].lunch.maps);
    assert.equal(mapsLink.origin + mapsLink.pathname, "https://www.google.com/maps/search/");
    assert.equal(mapsLink.searchParams.get("api"), "1");
    assert.equal(mapsLink.searchParams.get("query"), "Café de Teste, Rua do Exemplo 14, Macau");
    assert.match(generated.headers.get("content-type"), /wordprocessingml/);
    const generatedBuffer = Buffer.from(await generated.arrayBuffer());
    assert.equal(generatedBuffer.subarray(0, 2).toString(), "PK");
    const generatedZip = await require("jszip").loadAsync(generatedBuffer);
    const documentXml = await generatedZip.file("word/document.xml").async("string");
    const documentLinks = await generatedZip.file("word/_rels/document.xml.rels").async("string");
    assert.match(documentXml, /A viagem num relance/);
    const headings = ["A viagem num relance", "Onde vais ficar", "Hotel do Circuito", "De etapa em etapa", "Dia 1 ·"];
    let position = -1;
    for (const title of headings) {
        position = documentXml.indexOf(title, position + 1);
        assert.ok(position >= 0, title);
    }
    assert.match(documentXml, /<w:tbl>/);
    assert.match(documentXml, /Abrir no Google Maps/);
    assert.match(documentXml, /Chegada: 07\/04 18:40/);
    assert.match(documentXml, /Confirmar o terminal da ligação/);
    assert.match(documentLinks, /google.com\/maps\/search/);
    planMode = "generic";
    assert.equal((await generate()).status, 200);
    assert.equal(itineraryForWord.days[0].dinner, null);
    assert.equal(itineraryForWord.days[1].dinner, null);
    planMode = "wrongStay";
    assert.equal((await generate()).status, 502);
    planMode = "thin";
    assert.equal((await generate()).status, 502);
    planMode = "partial";
    assert.equal((await generate()).status, 502);
    planMode = "timeout";
    assert.equal((await generate()).status, 504);

    itinerary = newItineraryRoute();
    planMode = "complete";
    const pdfExport = await generate("pdf");
    assert.equal(pdfExport.status, 200);
    assert.equal(pdfExport.headers.get("content-type"), "application/pdf");
    const pdfBytes = Buffer.from(await pdfExport.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString(), "%PDF-");
    assert.match(pdfBytes.toString("latin1"), /google.com\/maps\/search/);
    assert.equal((await generate("html")).status, 400);

    let photoRequests = 0;
    const commons = load("src/lib/itinerary-images.ts", { "./studio-request": controls }, {}, async (url, options) => {
        assert.match(options.headers["User-Agent"], /TravelFrontiersItinerary/);
        if (String(url).startsWith("https://thumb.wikimedia.org/")) {
            photoRequests++;
            return new Response(fs.readFileSync("public/itinerary-covers/yangshuo-li-river.jpg"), { headers: { "Content-Type": "image/jpeg" } });
        }
        assert.ok(String(url).startsWith("https://commons.wikimedia.org/"));
        return Response.json({ query: { pages: [{ index: 1, imageinfo: [{
            thumburl: "https://thumb.wikimedia.org/landmark.jpg", thumbwidth: 960, thumbheight: 540,
            descriptionurl: "https://commons.wikimedia.org/wiki/File:Landmark.jpg",
            extmetadata: {
                Artist: { value: "<b>Example Author</b>" }, LicenseShortName: { value: "CC BY-SA 4.0" },
                LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/4.0/" },
            },
        }] }] } });
    });
    const photos = await commons.loadItineraryPhotos("Victoria Harbour", ["Victoria Harbour", "Lisbon Airport", "private@example.invalid"]);
    assert.equal(photos[0].author, "Example Author");
    assert.equal(photos[0].license, "CC BY-SA 4.0");
    assert.deepEqual(photos.slice(1), [null, null, null]);
    assert.equal(photoRequests, 1);

    const signatureModule = "src/lib/crm-email-signature.ts";
    const signatureDeps = {"./crm-precontract-documents": load("src/lib/crm-precontract-documents.ts")};
    const signature = load(signatureModule, signatureDeps, {
        CRM_QUOTE_FIN_URL: "https://example.invalid/fin?test=1&other=2",
        CRM_QUOTE_TERMS_URL: "https://example.invalid/terms",
    });
    const links = signature.configuredQuoteDocuments();
    assert.equal(Object.keys(links).length, 2);
    const signatureCid = "signature@example.invalid";
    const signed = signature.formatCrmEmail("Olá <cliente>\nTudo bem?", "pt", links, signatureCid);
    assert.match(signed.html, /Olá &lt;cliente&gt;<br>Tudo bem/);
    assert.match(signed.html, /src="cid:signature@example\.invalid"/);
    assert.match(signed.html, /fin\?test=1&amp;other=2/);
    assert.match(signed.text, /FIN .*https:\/\/example\.invalid\/fin/);
    assert.doesNotMatch(signature.formatCrmEmail("Olá", "pt", null, signatureCid).html, /example\.invalid\/(?:fin|terms)/);
    assert.equal(load(signatureModule, signatureDeps, { CRM_QUOTE_FIN_URL: "https://example.invalid/fin" }).configuredQuoteDocuments(), null);

    const recipientHelpers = load("src/lib/crm-email-recipients.ts");
    assert.deepEqual(recipientHelpers.parseEmailRecipients(" A@example.invalid; b@example.invalid\na@example.invalid "), {
        addresses: ["a@example.invalid", "b@example.invalid"], invalid: false,
    });
    assert.equal(recipientHelpers.parseEmailRecipients("a@example.invalid,Nome <b@example.invalid>").invalid, true);
    let composedMail, envelopeSent, loggedMail, finalState;
    let partialDelivery = false;
    const syntheticIban = (bank, account) => {
        const prefix = bank + account.padStart(15, "0");
        return ("PT50" + prefix + String(98n - BigInt(prefix + "00") % 97n).padStart(2, "0")).match(/.{1,4}/g).join(" ");
    };
    const paymentEnv = { CRM_GUPITRAVEL_IBAN: syntheticIban("0035","90003"), CRM_GUPITRAVEL_IBAN_ABANCA: syntheticIban("0170","90004") };
    const agencyPayment = load("src/lib/crm-agency-payment.ts", {}, paymentEnv);
    const precontractModel = {subject:"Condições de teste",body:"IBAN: segue em anexo.",attachments:["IbanGupiTravel.pdf"]};
    const email = load("src/app/api/crm/email/route.ts", {
        "@/lib/crm-office-api": {
            crmConfig: async () => ({}), uuid: () => true,
            privateJson: (body, status = 200) => Response.json(body, { status }),
            failure: cause => Response.json({ error: cause.message }, { status: cause.status ?? 400 }),
            CrmError: class extends Error { constructor(message, status) { super(message); this.status = status; } },
            rpc: async (_config, name, payload) => {
                if (name === "crm_begin_email_send") loggedMail = payload.p_message;
                if (name === "crm_finish_email_send") finalState = payload.p_state;
                return true;
            },
        },
        "@/lib/crm-email-context": {
            isEmailScope: () => true, emailRest: async () => [], emailScopeFilter: () => ({}),
            loadEmailContext: async () => ({ scope:"proposal",language:"pt",recipient:"client@example.invalid",fields:{},currentVersion:1,proposal_version:1,proposalStatus:"draft" }),
        },
        "@/lib/crm-mailbox": {
            mailBodyLimit: 24000,
            archiveSentMessage: async () => true,
            smtpTransport: () => ({ user: "sender@example.invalid", smtp: {
                sendMail: async ({ raw, envelope }) => {
                    envelopeSent = envelope.to;
                    composedMail = await require("mailparser").simpleParser(raw, { skipImageLinks: true });
                    return { accepted: partialDelivery ? envelope.to.slice(0, 1) : envelope.to };
                },
                close() {},
            } }),
        },
        "@/lib/crm-email-templates": load("src/lib/crm-email-templates.ts"),
        "@/lib/crm-travel-summary": load("src/lib/crm-travel-summary.ts"),
        "@/lib/crm-travel-document-shares": {},
        "@/lib/crm-email-template-store": load("src/lib/crm-email-template-store.ts", {
            "./crm-office-api": {},
            "./crm-email-context": { emailRest: async () => [] },
            "./crm-email-templates": load("src/lib/crm-email-templates.ts"),
        }),
        "@/lib/crm-invoice": {},
        "@/lib/crm-invoice-template": load("src/lib/crm-invoice-template.ts"),
        "@/lib/crm-precontract-documents": signatureDeps["./crm-precontract-documents"],
        "@/lib/crm-precontract-email": { readPrecontractTemplate: async () => precontractModel },
        "@/lib/crm-agency-payment": agencyPayment,
        "@/lib/crm-email-signature": signature,
        "@/lib/crm-email-recipients": recipientHelpers,
        "@/lib/studio-request": controls,
    }, {}, async url => {
        assert.equal(url,"https://promo.travelfrontiers.pt/documentos-pre-contratuais/iban");
        return new Response("%PDF-1.4", {headers:{"content-type":"application/pdf"}});
    });
    const draftResponse = await email.GET({nextUrl:new URL("https://site.test/api/crm/email?scope=proposal&id=example-proposal")});
    assert.equal(draftResponse.status,200);
    const paymentDraft = await draftResponse.json();
    const precontract = paymentDraft.templates.find(t=>t.key==="precontract");
    const paymentPreview = load("src/lib/crm-email-templates.ts").fillEmailTemplate(precontract.body,paymentDraft.context.precontractFields);
    assert.ok(paymentPreview.includes(paymentEnv.CRM_GUPITRAVEL_IBAN)&&paymentPreview.includes(paymentEnv.CRM_GUPITRAVEL_IBAN_ABANCA));
    assert.doesNotMatch(paymentPreview,/segue em anexo/);
    const quoteForm = new FormData();
    quoteForm.set("operation_id", "example-operation");
    quoteForm.set("scope", "proposal");
    quoteForm.set("id", "example-proposal");
    quoteForm.set("template", "quote");
    quoteForm.set("subject", "Proposta fictícia");
    quoteForm.set("body", "Segue a proposta.");
    quoteForm.set("file_quote", new File(["%PDF-1.4"], "proposta.pdf", { type: "application/pdf" }));
    quoteForm.set("to", "First@example.invalid, second@example.invalid; first@example.invalid");
    const sendQuote = () => email.POST(new Request("https://site.test/api/crm/email", { method: "POST", body: quoteForm }));
    assert.equal((await sendQuote()).status,409); // stale draft must be reviewed, not silently changed
    assert.equal(composedMail,undefined);
    quoteForm.set("template","precontract");
    quoteForm.set("body",paymentPreview);
    assert.equal((await sendQuote()).status,200);
    assert.ok(composedMail.text.includes(paymentEnv.CRM_GUPITRAVEL_IBAN));
    assert.ok(composedMail.text.includes(paymentEnv.CRM_GUPITRAVEL_IBAN_ABANCA));
    assert.match(composedMail.text,/Comprovativo de IBAN da GupiTravel · CGD/);
    quoteForm.set("template","quote");
    quoteForm.set("body","Segue a proposta.\n"+agencyPayment.agencyPaymentDetails("pt"));
    const quoteResult = await sendQuote();
    assert.equal(quoteResult.status, 200);
    assert.deepEqual(envelopeSent, ["first@example.invalid", "second@example.invalid"]);
    assert.deepEqual(composedMail.to.value.map(entry => entry.address), envelopeSent);
    assert.equal(composedMail.cc, undefined);
    assert.equal(loggedMail.recipient, "first@example.invalid, second@example.invalid");
    assert.equal(loggedMail.cc, null);
    const banner = composedMail.attachments.find(file => file.contentDisposition === "inline");
    assert.ok(banner && banner.contentType === "image/jpeg" && banner.size < 70_000);
    assert.match(composedMail.html, /src="cid:tf-signature-example-operation@travelfrontiers\.pt"/);
    assert.equal(banner.cid, "tf-signature-example-operation@travelfrontiers.pt");
    assert.match(composedMail.text, /example\.invalid\/fin/);
    assert.match(composedMail.html, /example\.invalid\/terms/);
    assert.deepEqual(composedMail.attachments.filter(file => file.contentDisposition !== "inline").map(file => file.filename), ["proposta.pdf"]);
    quoteForm.set("copy_agency", "true");
    assert.equal((await sendQuote()).status, 200);
    assert.deepEqual(envelopeSent, ["first@example.invalid", "second@example.invalid", "geral@gupitravel.pt"]);
    assert.equal(composedMail.cc.value[0].address, "geral@gupitravel.pt");
    assert.equal(loggedMail.cc, "geral@gupitravel.pt");
    partialDelivery = true;
    assert.equal((await sendQuote()).status, 502);
    assert.equal(finalState, "uncertain");
    quoteForm.set("to", "");
    assert.equal((await sendQuote()).status, 400);
    quoteForm.set("to", "invalid");
    assert.equal((await sendQuote()).status, 400);
    quoteForm.delete("to");
    assert.equal((await sendQuote()).status, 400);


    const operations = [];
    let deletionStarted = false;
    const deletionTransaction = {
        patch(id, builder) {
            builder({ ifRevisionId() { return this; }, unset() { return this; } });
            operations.push(["patch", id]); return this;
        },
        delete(id) { operations.push(["delete", id]); return this; },
        async commit() {},
    };
    const deletionClient = {
        withConfig({ token }) { assert.equal(token, "studio"); deletionStarted = true; return this; },
        fetch: async (query) => query.includes("sanity.fileAsset")
            ? [{ _id: "old-asset", shared: 0 }, { _id: "shared-asset", shared: 1 }]
            : [{ _id: "old", _rev: "v1", assetId: "old-asset" }, { _id: "drafts.old2", _rev: "v2", assetId: "shared-asset" }],
        transaction: () => deletionTransaction,
    };
    const source = load("src/app/api/itinerary-source/route.ts", {
        "@/lib/crm-api": auth, "@/lib/studio-request": controls,
        "@/lib/itinerary-source": {},
        "@/sanity/client": { writeClient: deletionClient },
    });
    const path = "itinerary-source?action=delete-legacy";
    assert.equal((await source.POST(request(path, null, { confirmed: true }))).status, 401);
    assert.equal((await source.POST(request(path, "Bearer studio", {}))).status, 400);
    assert.equal(deletionStarted, false);
    const removed = await source.POST(request(path, "Bearer studio", { confirmed: true }));
    assert.deepEqual(await removed.json(), { documents: 2, files: 1, retainedFiles: 1 });
    assert.deepEqual(operations, [["patch", "old"], ["delete", "old"], ["patch", "drafts.old2"], ["delete", "drafts.old2"], ["delete", "old-asset"]]);

    const { calculateCommission, suggestTripCommission } = load("src/lib/commission.ts");
    const suggested = suggestTripCommission(1000.13, 3);
    assert.equal(calculateCommission(suggested).netPrice, 880.11);
    assert.equal(calculateCommission({...suggested, selfTravels:true, cedeCommission:true, requestedCession:10}).netPrice, 880.11);
    assert.equal(calculateCommission({...suggested, bookingGross:undefined}).netPrice, 880.12);
    assert.equal(suggestTripCommission(1000.13, 3).commission, 120.02);
    assert.equal(suggestTripCommission(1000.13, 3).travelerPrice, 333.38);
    const base = { commission: 100, travelerCount: 3, travelerPrice: 100, selfTravels: false, shareSaving: false, cedeCommission: true, requestedCession: 0.01 };
    assert.deepEqual(calculateCommission(base).otherPriceGroups, [{ count: 2, price: 100 }, { count: 1, price: 99.99 }]);
    const workbook = { ...base, commission: 617.49, travelerCount: 4, travelerPrice: 1286, selfTravels: true, cedeCommission: false, requestedCession: 0 };
    const personal = calculateCommission(workbook);
    assert.equal(personal.commissionPerTraveler, 154.3725);
    assert.equal(personal.ownPrice, 1142.94);
    assert.equal(personal.netCommission, 370.49);
    assert.equal(personal.totalCollected, 5000.94);
    assert.deepEqual(personal.otherPriceGroups, [{ count: 3, price: 1286 }]);
    const shared = calculateCommission({ ...workbook, shareSaving: true });
    assert.equal(shared.ownPrice, 1250.24);
    assert.deepEqual(shared.otherPriceGroups, [{ count: 1, price: 1250.24 }, { count: 2, price: 1250.23 }]);
    assert.equal(shared.totalCollected, personal.totalCollected);
    const cession = calculateCommission({ ...workbook, cedeCommission: true, requestedCession: 30 });
    assert.equal(cession.netCommission, 340.49);
    assert.equal(cession.totalCollected, 4970.94);
    const absent = calculateCommission({ ...workbook, selfTravels: false });
    assert.equal(absent.netCommission, 493.99);
    assert.equal(absent.totalCollected, 5144);
    const solo = calculateCommission({ ...workbook, travelerCount: 1, cedeCommission: true, requestedCession: 50 });
    assert.equal(solo.netCommission, 0);
    assert.equal(solo.ownPrice, 675.20);
    assert.equal(solo.ceded, 0);
    for (const selfTravels of [false, true]) for (const shareSaving of [false, true]) for (let count = 1; count <= 50; count++) {
        const result = calculateCommission({ ...base, travelerCount: count, selfTravels, shareSaving });
        const sum = (result.ownPrice ?? 0) + result.otherPriceGroups.reduce((total, group) => total + group.count * group.price, 0);
        assert.equal(Math.round(sum * 100), Math.round(result.totalCollected * 100));
    }
    console.log("PASS: Studio authorization, cron secret, reversible promotion archiving, translation errors and limits, complete itinerary Word output and timeout, legacy itinerary deletion authorization and shared asset protection, commission cents.");
})().catch(error => { console.error(error); process.exitCode = 1; });
