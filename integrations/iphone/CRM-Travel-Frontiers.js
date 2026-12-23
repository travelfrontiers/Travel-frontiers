// Scriptable · CRM Travel Frontiers · Widget médio. Não colar chaves neste ficheiro.
const crm = "https://promo.travelfrontiers.pt/admin/crm";
const endpoint = "https://promo.travelfrontiers.pt/api/crm/iphone-widget";
const key = "pt.travelfrontiers.crm.iphone-widget.token.v1";
const date = new Date();
const sample = { version: 1, updatedAt: date.toISOString(),
  payments: { pending: 3, overdue: 1, next: "2027-01-08" },
  checkins: { pending: 2, open: 1, next: "2027-01-06T09:30:00Z" },
  actions: { pending: 3, urgent: 1, next: "2027-01-08", nextKind: "Tarefa" } };
function valid(data) {
  function count(n) { return Number.isSafeInteger(n) && n >= 0; }
  return data?.version === 1 && Number.isFinite(Date.parse(data.updatedAt)) &&
    count(data.payments?.pending) && count(data.payments?.overdue) &&
    (data.payments.next === null || /^\d{4}-\d{2}-\d{2}$/.test(data.payments.next)) &&
    count(data.checkins?.pending) && count(data.checkins?.open) &&
    data.checkins.open <= data.checkins.pending &&
    (data.checkins.next === null || Number.isFinite(Date.parse(data.checkins.next))) &&
    count(data.actions?.pending) && count(data.actions?.urgent) && data.actions.urgent <= data.actions.pending &&
    (data.actions.next === null || /^\d{4}-\d{2}-\d{2}$/.test(data.actions.next)) &&
    (data.actions.nextKind === null || ["Tarefa", "Hotel", "Voo", "Partida", "Regresso"].includes(data.actions.nextKind));
}
async function load(token) {
  const request = new Request(endpoint);
  request.headers = { Accept: "application/json", Authorization: "Bearer " + token };
  request.timeoutInterval = 10;
  request.onRedirect = () => null;
  try {
    const data = await request.loadJSON();
    if (request.response?.statusCode === 200 && valid(data)) return { data };
  } catch { /* No response details or credentials on screen. */ }
  return { message: request.response?.statusCode === 401 ? "Chave inválida ou por ativar." : "Não foi possível atualizar." };
}
function label(container, value, size, color, bold = false) {
  const text = container.addText(value);
  text.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  text.textColor = new Color(color);
  text.lineLimit = 1;
  text.minimumScaleFactor = 0.75;
}
function when(value, withTime = false) {
  if (value === null) return null;
  if (!withTime) return value.slice(8, 10) + "/" + value.slice(5, 7);
  const local = new Date(value);
  const zone = "Europe/Lisbon";
  return new Intl.DateTimeFormat("pt-PT", { timeZone: zone, day: "2-digit", month: "2-digit" }).format(local) +
    " · " + new Intl.DateTimeFormat("pt-PT", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(local);
}
function column(row, heading, count, detail, next, urgent) {
  const stack = row.addStack();
  stack.layoutVertically();
  label(stack, heading, 12, "B6C2D3", true);
  label(stack, String(count), 28, "F8FAFC", true);
  label(stack, detail, 11, urgent ? "FFB777" : "B6C2D3");
  if (next) label(stack, next, 11, "B6C2D3");
}
function render(result, demo) {
  const widget = new ListWidget();
  widget.backgroundColor = new Color("122035");
  widget.setPadding(12, 14, 11, 14);
  widget.url = crm;
  widget.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
  label(widget, "TRAVEL FRONTIERS  ·  CRM", 11, "8BDACE", true);
  widget.addSpacer(7);
  if (!result.data) {
    label(widget, result.message || "Ligação por configurar.", 14, "F8FAFC", true);
    widget.addSpacer();
    label(widget, "Toca para abrir o CRM", 11, "B6C2D3");
    return widget;
  }
  const { payments, checkins, actions, updatedAt } = result.data;
  const row = widget.addStack();
  column(row, "Pagamentos · 7d", payments.pending, payments.overdue + " em atraso",
    payments.next ? "Próximo: " + when(payments.next) : null, payments.overdue > 0);
  row.addSpacer();
  column(row, "Check-ins · 14d", checkins.pending, checkins.open + (checkins.open === 1 ? " aberto" : " abertos"),
    checkins.next ? "Próx.: " + when(checkins.next, true) : null, checkins.open > 0);
  row.addSpacer();
  column(row, "Ações · 14d", actions.pending, actions.urgent + " urgentes",
    actions.next ? actions.nextKind + ": " + when(actions.next) : actions.pending ? "Sem data" : null, actions.urgent > 0);
  widget.addSpacer();
  label(widget, demo ? "EXEMPLO · DADOS FICTÍCIOS" : "Atualizado " + when(updatedAt, true) + " (Lisboa)", 10, "B6C2D3");
  return widget;
}

let demo = args.widgetParameter?.trim().toLowerCase() === "demo";
let result;
if (!config.runsInWidget) {
  const menu = new Alert();
  menu.title = "CRM Travel Frontiers";
  menu.addAction("Pré-visualizar exemplo");
  menu.addAction("Ligar ou testar CRM");
  if (Keychain.contains(key)) menu.addDestructiveAction("Desligar deste iPhone");
  menu.addCancelAction("Fechar");
  const action = await menu.presentAlert();
  if (action === 0) demo = true;
  if (action === 1) {
    const editor = new Alert();
    editor.title = "Chave do widget";
    editor.message = "Cola apenas a chave do widget. Deixa vazio para testar a chave guardada.";
    editor.addSecureTextField("Chave de acesso");
    editor.addAction("Testar");
    editor.addCancelAction("Cancelar");
    if (await editor.presentAlert() === 0) {
      const entered = editor.textFieldValue(0).trim();
      const token = entered || (Keychain.contains(key) ? Keychain.get(key) : "");
      result = /^[0-9a-f]{64}$/.test(token) ? await load(token) : { message: "Chave em falta ou inválida." };
      if (result.data && entered) Keychain.set(key, entered);
    }
  }
  if (action === 2 && Keychain.contains(key)) Keychain.remove(key);
  if (action >= 0) await render(demo ? { data: sample } : result || {}, demo).presentMedium();
} else {
  result = demo ? { data: sample } : Keychain.contains(key) ? await load(Keychain.get(key)) : {};
  Script.setWidget(render(result, demo));
}
Script.complete();
