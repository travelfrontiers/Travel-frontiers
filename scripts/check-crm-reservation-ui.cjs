// Run from the repository root. Mount the CRM in memory with synthetic bookings and no network.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("path"),
  ts = require("typescript"),
  { JSDOM } = require("jsdom");
const { window: w } = new JSDOM("<div id=root></div>", {
  url: "https://synthetic.invalid/admin/crm",
  pretendToBeVisual: true,
});
const d = w.document;
Object.assign(global, {
  window: w,
  document: d,
  FormData: w.FormData,
  requestAnimationFrame: w.requestAnimationFrame.bind(w),
  cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  HTMLElement: w.HTMLElement,
  HTMLInputElement: w.HTMLInputElement,
  HTMLButtonElement: w.HTMLButtonElement,
  HTMLDetailsElement: w.HTMLDetailsElement,
  Element: w.Element,
  localStorage: w.localStorage,
  location: w.location,
  history: w.history,
});
w.HTMLElement.prototype.scrollIntoView = function () {
  w.last = this;
};
w.scrollTo = () => {};
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
w.HTMLElement.prototype.scrollTo = () => {};
const React = require("react"),
  root = require("react-dom/client").createRoot(d.querySelector("#root")),
  cache = {},
  client = { config: () => ({ token: "demo" }) },
  user = { email: "admin@example.invalid" };
function load(file) {
  if (file.endsWith("css"))
    return {
      default: new Proxy({}, { get: (_, key) => (file.includes("tabs") ? "ui_" + key : "IXUaVG_" + key) }),
    };
  const base = [file, file + ".ts", file + ".tsx", file + ".mjs"].find(
    (f) => fs.existsSync(f) && fs.statSync(f).isFile(),
  );
  if (!base) throw Error("Missing " + file);
  if (cache[base]) return cache[base];
  const contents = fs
    .readFileSync(base, "utf8")
    .replace(/const adminEmail = "[^"]+";/, 'const adminEmail = "admin@example.invalid";');
  const code = ts.transpileModule(contents, {
    fileName: base,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;
  const out = (cache[base] = {});
  function imp(n) {
    if (n === "sanity") return { useClient: () => client, useCurrentUser: () => user };
    if (n.startsWith("@/")) return load(path.resolve("src", n.slice(2)));
    if (n.startsWith(".")) return load(path.resolve(path.dirname(base), n));
    return require(n);
  }
  try {
    Function("exports", "require", code)(out, imp);
  } catch (e) {
    console.error(base);
    throw e;
  }
  return out;
}
const trip = {
  id: "trip1",
  status: "confirmed",
  destination: "Japão · Quioto e Tóquio",
  reference: "TF-1042",
  operator: "Operador de exemplo",
  currency: "EUR",
  total_amount: 4260,
  departure_date: "2027-04-11",
  return_date: "2027-04-17",
  adults: 4,
  children_count: 0,
  client_id: "c1",
  client_ids: ["c1", "c2", "c3", "c4"],
  tasks: [],
  services: [
    ["flight", "Lisboa → Osaka"],
    ["transfer", "Transfer · Aeroporto ao hotel"],
    ["accommodation", "Quioto · Hotel Jardim"],
    ["other", "Comboio · Quioto → Tóquio"],
    ["insurance", "Seguro Silver Plus"],
    ["flight", "Tóquio → Lisboa"],
  ].map(([service_type, title], i) => ({
    id: "s" + i,
    trip_id: "trip1",
    service_type,
    title,
    provider: "Operador",
    reference: "AB" + i,
    booking: { status: "confirmed" },
    starts_on: "2027-04-" + (11 + i),
    ends_on: "2027-04-" + (12 + i),
    sort_order: i,
  })),
};
const summary = {
  ...trip,
  version: 1,
  trip_id: trip.id,
  customer_received: 2000,
  customer_net: 2000,
  balance: 2260,
  scheduled_total: 0,
  overdue_count: 0,
  commission_net: 0,
  commission_expected: 340.8,
  payable_total: 4260,
  traveler_ids: trip.client_ids,
};
const detail = {
  summary,
  adults: 4,
  traveler_count: 4,
  traveler_names: { c1: "Bruno" },
  receipts: trip.client_ids.map((payer_id,i)=>({id:"r"+i, payer_id, amount:500, kind:"customer_payment", paid_on:"2027-03-01", method:"transfer", received_by:"agency"})),
  schedule: [{ id:"due1", label:"Última prestação", amount_remaining:2260, amount:2260, due_on:"2027-04-04" }],
  files: [],
  discounts: [],
  reviews: [],
  split_settings: { revision: 1, quotas: { c1: 96500, c2: 110500, c3: 109000, c4: 110000 }, receipts: {} },
};
const clients = trip.client_ids.map((id, i) => ({
  id,
  full_name: ["Bruno", "Ana", "Pedro", "Rita"][i],
  email: "c" + i + "@example.invalid",
}));
const lead = {id:"l1",full_name:"Teste",destination:"Teste",status:"new",adults:2,
  email:null,children_ages:[],created_at:"2026-12-01",recent_proposals:[],active_proposals:[]};
const requests = [];
let rejectDocuments;
global.fetch = async (url, options = {}) => {
  requests.push([url, options.method || "GET"]);
  if(url.endsWith("/documents") && !rejectDocuments)return new Promise((_,reject)=>{rejectDocuments=reject;});
  if (url.includes("/agency-iban?bank=")) return Response.json({iban:url.endsWith("CGD")?"CGD-TEST":"ABANCA-TEST"});
  if (url.includes("billing=1")) return Response.json({
    rows: clients.map(c => ({ id: c.id, name: c.full_name, paid: 50000, invoiced: 30000, pending: 20000, hasTaxId: true })),
    currency: "EUR", unassigned: 0, splitRevision: 1, total: 80000, financeVersion: summary.version,
  });
  if (url.includes("finance?")) return Response.json(detail);
  if (url.endsWith("/finance")) return Response.json({ trips: [
    summary, ...[0,-5,null,50,60].map((balance,i)=>({...summary,trip_id:"extra"+i,reference:"Outros-"+i,
      balance,archived_at:i===3?"2026-12-14":null,status:i===4?"cancelled":"confirmed"}))
  ] });
  const data = {
    files: [],
    configured: true,
    writeEnabled: true,
    folders: [],
    trips: [{...trip,lead_id:"l2"}],
    clients,
    leads: [lead,{...lead,id:"linked",full_name:"Com email",email_links:[{id:"mail"}]},{...lead,id:"l2",full_name:"Com viagem"},{...lead,id:"l3",full_name:"Com proposta",recent_proposals:[{id:"p1",status:"expired"}]}],
    documents: [],
    messages: [],
    history: [],
    replies: [],
    total: 0,
    alerts: [],
    board: null,
    today: "2026-12-14",
    payments: [],
    proposals: [],
    contacts: [],
    business: null,
  };
  return Response.json(data);
};
global.IS_REACT_ACT_ENVIRONMENT = true;
const all = (q) => Array.from(d.querySelectorAll(q)),
  sel = (q) => d.querySelector(q),
  btn = (t) => all("button").find((b) => !b.closest("[hidden]") && b.textContent.trim() === t);
async function click(b) {
  if (typeof b === "string") b = btn(b);
  assert(
    b,
    "missing button " +
      all("button")
        .slice(0, 20)
        .map((b) => b.textContent.trim()),
  );
  await React.act(async () => {
    b.click();
  });
}
async function run() {
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const App = load(path.resolve("src/components/crm-studio-tool")).default;
  await React.act(async () => {
    root.render(React.createElement(App));
  });
  assert(sel('[aria-labelledby="crm-business-heading"]'));
  assert(sel('[aria-label="Agenda"]'));
  assert(rejectDocuments, "The dashboard must render before documents arrive");
  await React.act(async()=>rejectDocuments(new Error("offline")));
  assert(!d.body.textContent.includes("Tudo em dia"));
  assert(d.body.textContent.includes("Verificação de documentos indisponível"));
  await click("Tentar novamente");
  assert(!d.body.textContent.includes("Verificação de documentos indisponível"));
  assert.equal(requests.filter(([url])=>url.endsWith("/leads")).length,1);
  assert.deepEqual(all('#crm-sidebar > button').map(b => b.textContent.trim()), [
    "Início", "Pedidos", "Viagens", "Clientes", "Financeiro", "Mais",
  ]);
  assert(all("#crm-sidebar button").find(b => b.textContent === "Propostas").closest("[hidden]"));
  await click("Links");
  assert.deepEqual(all("#crm-links a").map(a=>a.textContent.trim()), ["Airmet","Cotur","Gupi","Studio · Promoções"]);
  assert(sel("#crm-links").textContent.includes("Copiar IBAN GupiTravel · CGD"));
  assert(sel("#crm-links").textContent.includes("Copiar IBAN GupiTravel · ABANCA"));
  const copied = [];
  Object.defineProperty(w.navigator,"clipboard",{value:{writeText: async value=>copied.push(value)}, configurable:true});
  // The component uses navigator (browser global).
  Object.defineProperty(global,"navigator",{value:w.navigator, configurable:true});
  await click("Copiar IBAN GupiTravel · CGD");
  await click("Copiar IBAN GupiTravel · ABANCA");
  assert.deepEqual(copied,["CGD-TEST","ABANCA-TEST"]);
  await click(sel('[aria-label="Fechar links"]'));
  assert(!sel("#crm-links"));
  await click("Pagamentos");
  const content = sel("#crm-content");
  assert(content.textContent.includes("TF-1042") && !content.textContent.includes("Outros-"));
  await click(sel('[aria-label="Filtrar pagamentos"] button:last-child'));
  assert.equal(all("#crm-content li").filter(row=>row.textContent.includes("Outros-")).length,5);
  await click("Pedidos");
  assert.equal(all('[aria-label^="Apagar pedido de "]').length,1);
  assert(sel('[aria-label="Apagar pedido de Teste"]'));
  assert.equal(all('[aria-label^="Arquivar pedido de "]').length,4);
  assert(!sel('[aria-label="Apagar pedido de Com email"]'));
  let asked=false;
  w.confirm=(question)=>{asked=question.includes("Teste");return false;};
  await click("Apagar");
  assert(asked && btn("Apagar"));
  console.log("Links, pending balances, history, protected requests and cancelled deletion OK");
  const search = sel('#crm-sidebar [aria-label="Pesquisa global"]');
  assert(!sel("#crm-global-search"));
  await click(search);
  assert.equal(d.activeElement, sel("#crm-global-search"));
  await React.act(async () => d.dispatchEvent(new w.KeyboardEvent("keydown", {key:"Escape", bubbles:true})));
  assert.equal(d.activeElement, search);
  assert(!sel("#crm-global-search"));
  await React.act(async () => w.dispatchEvent(new w.KeyboardEvent("keydown", {key:"k", metaKey:true})));
  assert(sel("#crm-global-search"));
  await click("Viagens");
  assert(!sel("#crm-global-search"));
  assert(sel('ul[aria-label="Reservas"]'));
  await click(sel('button[aria-label="Recolher menu"]'));
  await click("Clientes");
  assert(sel('#crm-content[data-view="clients"]'));
  await click("Viagens");
  assert(sel('button[aria-label="Expandir menu"]'));
  await click(sel('button[aria-label="Expandir menu"]'));
  console.log("Search, shortcut, Escape and one-click navigation OK");
  await click("Comissões");
  assert(!btn("Registar recebimento"), "No commission receipts on a future trip");
  await click("Ver movimentos");
  assert(sel("dialog[open]") && !btn("Registar recebimento"));
  assert(!sel("dialog[open]").textContent.includes("Pagamentos e reembolsos do cliente"));
  await click(sel('[aria-label="Fechar comissões"]'));
  await click("Rever comissão");
  assert(sel('dialog[open] [aria-label="Reconciliação da comissão"]'));
  await click(sel('[aria-label="Fechar comissões"]'));
  assert(sel('#crm-content[data-view="commissions"]'));
  await click("Viagens");
  console.log("Direct commission review and history, forecast guard OK");
  await click("Kanban");
  await click(sel('button[aria-label^="Importar por OCR"]'));
  assert(sel("#trip-ocr-trip1").open);
  console.log("Board to OCR OK");
  const tab = (t) => sel('.ui_links button[aria-label="' + t + '"]');
  await click(tab("Resumo"));
  assert.equal(all(".ui_links button").length, 14);
  assert(!requests.some(([url]) => url.includes("billing=1") || url.includes("/invoices?")));
  assert(!sel('[aria-label="Faturação por cliente"]'));
  const due = sel('[aria-label="Pagamentos a vencer"] > button');
  assert(due.textContent.includes("Última prestação"));
  await click(due);
  assert.equal(d.activeElement.id, "crm-payment-schedule-due1");
  assert(!sel('[aria-label="Faturação por cliente"]'));
  await click(sel('button[aria-label="Registar pagamento de Bruno"]'));
  const individualAmount = sel('input[name=amount]');
  assert.equal(individualAmount.value, "465.00");
  await click(Array.from(individualAmount.closest("form").querySelectorAll("button")).find(b => b.textContent.trim() === "Cancelar"));
  assert(sel('header a[href="/admin/roteiros?viagem=trip1"]'));
  await click("Adicionar fatura");
  assert(sel("#add-invoice-trip1").open);
  assert(sel('[aria-label="Faturação por cliente"]'));
  assert(sel('button[aria-label="Registar pagamento de Bruno"]').closest("[hidden]"));
  assert(sel('#add-invoice-trip1 input[type=file]'));
  await click(tab("Resumo"));
  await click("Registar pagamento");
  assert(sel("#receipt-trip1 input[name=amount]"));
  await click(tab("Resumo"));
  console.log("Dashboard, navigation and direct actions OK");
  await click("Editar reserva");
  let input = sel("#trip-editor-trip1 [name=destination]");
  input.value = "Draft";
  assert(sel("#trip-editor-trip1").open);
  await click(tab("Voos"));
  await click(tab("Resumo"));
  assert.equal(input.value, "Draft");
  assert(input.isConnected);
  await click(
    all("button").find((b) => b.textContent.includes("Tóquio → Lisboa") && b.closest("#trip1-panel-summary")),
  );
  assert.equal(d.activeElement.id, "crm-trip-service-s5");
  console.log("14 links, booking draft, exact flight OK");
  await click("← Voltar a Viagens");
  assert.equal(all("button").find(b => b.textContent.trim() === "Kanban").getAttribute("aria-pressed"), "true");
  await click("Lista detalhada");
  await click(sel('button[aria-label^="Registar pagamento"]'));
  let amount = sel("#receipt-trip1 input[name=amount]");
  assert(amount);
  amount.value = "85.40";
  await click(tab("Comissão"));
  await click(tab("Documentos"));
  await click(tab("Pagamentos"));
  assert.equal(sel("#receipt-trip1 input[name=amount]").value, "85.40");
  console.log("List to receipt, payment draft after commission and documents OK");
  await click("Todas");
  assert.equal(sel(".ui_links").dataset.expanded, "true");
  await click(tab("Hotéis"));
  assert.equal(sel(".ui_links").dataset.expanded, "false");
  await click(tab("Resumo"));
  await click(btn("Importar por OCR"));
  assert(sel("#trip-ocr-trip1").open);
  console.log("Mobile menu and repeated OCR OK");
  trip.status = summary.status = "completed";
  await React.act(async () => root.render(React.createElement(App, { key: "completed" })));
  await click("Comissões");
  await click("Registar recebimento");
  const receipt = sel("dialog[open] #commission-receipt-trip1");
  assert(receipt && receipt.querySelector("input[name=amount]"));
  assert.equal(receipt.querySelector("[name=kind]").value, "commission_payment");
  assert(!receipt.querySelector("[name=payer_id]"));
  await click(sel('[aria-label="Fechar comissões"]'));
  assert(sel('#crm-content[data-view="commissions"]'));
  console.log("One-click commission receipt from the list OK");
  assert.deepEqual(
    requests.filter(([, method]) => method !== "GET"),
    [],
  );
  const {PaymentSplit}=load(path.resolve("src/components/crm-payment-split"));
  const plan={base:9000,deadline:"2027-01-03",extras:[{label:"eSIM",amount:1000}]};
  const split_settings={currency:"EUR",revision:1,quotas:{a:10000},prices:{a:plan},receipts:{}};
  const single={summary:{trip_id:"trip",version:2,status:"confirmed",traveler_id:"a",balance:110,payable_total:110,currency:"EUR",customer_net:0},
    receipts:[],schedule:[],traveler_names:{a:"Teste"},traveler_count:1,split_settings};
  let saved;
  const save=async(_,init)=>{
    saved=JSON.parse(init.body);
    return Response.json({settings:{...split_settings,revision:2,quotas:saved.shares,prices:saved.prices}});
  };
  await React.act(async()=>root.render(React.createElement(PaymentSplit,{detail:single,authorizedFetch:save,busy:false})));
  await click("Rever diferença · preços e extras");
  const newBase=sel('input[inputmode=decimal]');
  await React.act(async()=>{
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,"value").set.call(newBase,"100.00");
    newBase.dispatchEvent(new w.Event("input",{bubbles:true}));
  });
  await click("Guardar preços");
  assert.deepEqual(saved.prices.a,{...plan,base:10000});
  assert.equal(saved.shares.a,11000);
  console.log("Price corrections preserve extras and deadlines");
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await React.act(async () => root.unmount());
    w.close();
  });
