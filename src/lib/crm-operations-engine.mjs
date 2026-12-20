export function buildActions({today,now,payments,leads,proposals,trips,tasks,services,horizon=7,extended=false,allPayments=false}){
 const day=value=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Lisbon",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));
 const delta=date=>Math.round((Date.parse(date+"T12:00:00Z")-Date.parse(today+"T12:00:00Z"))/86400000);
 const dateValid=date=>typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date));
 const clean=(value,fallback="Viagem")=>String(value||fallback).replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)||fallback;
 const money=(amount,currency)=>new Intl.NumberFormat("pt-PT",{style:"currency",currency,minimumFractionDigits:2,maximumFractionDigits:2}).format(amount);
 const liveTrip=t=>t&&!t.archived_at&&t.status!=="cancelled";
 const activeTrip=t=>liveTrip(t)&&["planning","confirmed","travelling"].includes(t.status);
 const activeLead=l=>l&&!l.archived_at&&!["won","lost"].includes(l.status);
 const tripMap=new Map(trips.map(t=>[t.id,t])),leadMap=new Map(leads.map(l=>[l.id,l])),serviceMap=new Map(services.map(s=>[s.id,s]));
 const output=[],monday=new Date(today+"T12:00:00Z").getUTCDay()===1;
 const url=(type,id,tab,taskId,paymentId)=>"https://promo.travelfrontiers.pt/admin/crm?"+Object.entries({tf_action:type,tf_id:id,...(tab?{tf_tab:tab}:{}),...(paymentId?{tf_payment:paymentId}:{}),...(taskId?{tf_task:taskId}:{})}).map(([k,v])=>encodeURIComponent(k)+"="+encodeURIComponent(v)).join("&");
 const add=(kind,id,date,title,detail,priority,target,stage,extra={})=>output.push({key:kind+":"+id,kind,date,title,detail,priority,stage,target,url:url(target.type,target.id,target.tab,target.taskId,target.paymentId),...extra});
 for(const p of payments){
   if(!liveTrip(tripMap.get(p.trip_id))||!dateValid(p.due_on)||p.amount_remaining==null||!Number.isFinite(Number(p.amount_remaining))||Number(p.amount_remaining)<=0)continue;
   const d=delta(p.due_on);if(!allPayments&&d>horizon)continue;
   add("payment",p.id,p.due_on,tripTitle(tripMap.get(p.trip_id),clean(p.destination)),"Pagamento pendente: "+money(Number(p.amount_remaining),p.currency),d<=0?1:d<=2?2:3,{type:"trip",id:p.trip_id,tab:"payments",paymentId:p.id},d<0?"overdue":d===0?"today":"upcoming",{amount:Number(p.amount_remaining),currency:p.currency,days:d,notify:[7,2,1,0,-1].includes(d)||(monday&&d< -1)});
 }
 const scheduled=new Map();
 for(const l of leads){
   if(!activeLead(l)||!dateValid(l.follow_up_date))continue;
   const d=delta(l.follow_up_date);if(d>(extended?horizon:2))continue;
   add("followup",l.id,l.follow_up_date,clean(l.destination,"Pedido de viagem"),"Rever contacto agendado; consultar comunicações antes de enviar.",d<=0?2:3,{type:"lead",id:l.id},d<0?"overdue":d===0?"today":"upcoming",{days:d,notify:d===0||d===-1||(monday&&d< -1)});
   scheduled.set(l.id,d);
 }
 for(const p of proposals){
   if(p.status!=="sent"||!dateValid(p.valid_until)||p.trip_id&&!liveTrip(tripMap.get(p.trip_id))||p.lead_id&&!activeLead(leadMap.get(p.lead_id)))continue;
   const d=delta(p.valid_until);if(d>(extended?horizon:2)||d< -1)continue;
   if(p.lead_id&&scheduled.has(p.lead_id)&&scheduled.get(p.lead_id)<=0&&d>0)continue;
   add("proposal",p.id,p.valid_until,p.trip_id?tripTitle(tripMap.get(p.trip_id),clean(p.destination,"Proposta")):clean(p.destination,"Proposta"),"Rever validade da proposta enviada.",d<=0?2:3,{type:"proposal",id:p.id},d<0?"overdue":d===0?"today":"upcoming",{days:d,notify:[2,0,-1].includes(d),version:p.current_version});
 }
 for(const t of tasks){
   const trip=tripMap.get(t.trip_id);
   if(!liveTrip(trip)||t.completed||!t.due_at||!Number.isFinite(Date.parse(t.due_at)))continue;
   const date=day(t.due_at),d=delta(date);
   if(t.source_service_id){
     const s=serviceMap.get(t.source_service_id);
     if(!activeTrip(trip)||!s||s.trip_id!==trip.id||s.service_type!=="flight"||s.booking?.status==="cancelled"||(!extended&&Date.parse(t.due_at)>Date.parse(now))||(extended&&d>horizon))continue;
     if(s.departure_at?Date.parse(s.departure_at)<=Date.parse(now):!dateValid(s.starts_on)||s.starts_on<today)continue;
     add("checkin",t.id,date,tripTitle(trip),s.booking?.checkin_local?"Rever check-in: horário registado; confirmar na companhia.":"Rever check-in: abertura estimada; confirmar na companhia.",1,{type:"trip",id:trip.id,tab:"flights"},"due",{days:d,notify:false,existingReminder:true});
   }else{
     if(d>(extended?horizon:2))continue;
     add("task",t.id,date,tripTitle(trip),clean(t.title,"Rever tarefa pendente"),d<=0?2:3,{type:"trip",id:trip.id,tab:"tasks",taskId:t.id},d<0?"overdue":d===0?"today":"upcoming",{days:d,notify:d===0||d===-1||(monday&&d< -1)});
   }
 }
 return output.sort((a,b)=>a.priority-b.priority||a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
}
export function paymentFingerprint(action){
 return action.kind==="payment"?action.key+":"+action.date:null;
}
export function includeNewPayments(actions,previouslyNotified=[]){
 const seen=new Set(previouslyNotified);
 return actions.map(a=>a.kind==="payment"&&a.days>=0&&a.days<=7&&!seen.has(paymentFingerprint(a))?{...a,notify:true}:a);
}
export function makeMessage(actions,today,legacyClaimed,label="Operações"){
 const eligible=actions.filter(a=>a.notify&&!(legacyClaimed&&a.kind==="payment"&&[7,0,-1].includes(a.days)));
 if(!eligible.length)return {text:"",count:0,shown:0,payments:[],preparations:[]};
 const escape=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
 const heading="Travel Frontiers · "+label+"\n"+today.split("-").reverse().join("/")+" · "+eligible.length+" ação(ões)\n";
 const sections=[],payments=[],preparations=[];let length=heading.length+250;
 for(const a of eligible){
   const when=a.kind==="contact"?a.date.split("-").reverse().join("/"):a.kind==="commission"?"Revisão de comissão":a.kind==="preparation"?(a.days===0?"Serviço/partida hoje":"Serviço/partida daqui a "+a.days+" dia(s)"):a.days===0?"Hoje":a.kind==="payment"&&a.days===1?"Amanhã":a.days<0?"Em atraso há "+Math.abs(a.days)+" dia(s)":"Daqui a "+a.days+" dia(s)";
   const line="\n"+(a.priority===1?"🔴":a.priority===2?"🟠":"📅")+" <b>"+escape(a.title)+"</b> · "+when+"\n"+escape(a.detail)+"\n<a href=\""+escape(a.url)+"\">Abrir ficha</a>\n";
   if(length+line.length>3800)break;
   sections.push(line);length+=line.length;
   const fingerprint=paymentFingerprint(a);if(fingerprint)payments.push(fingerprint);
   if(a.kind==="preparation"||a.kind==="contact")preparations.push(a.key+":"+a.date);
 }
 const omitted=eligible.length-sections.length;
 return {text:heading+sections.join("")+(omitted?"\n+"+omitted+" ações · <a href=\"https://promo.travelfrontiers.pt/admin/crm\">Consultar CRM</a>":""),count:eligible.length,shown:sections.length,payments,preparations};
}

export function tripTitle(trip,fallback="Viagem"){
 const clean=(v,n)=>String(v||"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,n);
 const dest=clean(trip?.destination,120)||fallback,ref=clean(trip?.reference,80);
 return dest+(ref?" · Reserva "+ref:trip?.id?" · Ficha "+String(trip.id).slice(0,8):"");
}
export function preparationActions({today,now,trips,services,tasks,finance,emails,deliveryIds}){
 const delta=date=>Math.round((Date.parse(date+"T12:00:00Z")-Date.parse(today+"T12:00:00Z"))/86400000);
 const dateValid=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d));
 const active=new Map(trips.filter(t=>!t.archived_at&&["planning","confirmed","travelling"].includes(t.status)).map(t=>[t.id,t]));
 const labels={pending:"por confirmar",requested:"confirmação solicitada",issue:"problema registado"};
 const actions=[],add=(trip,key,date,detail,tab)=>{
  const days=delta(date);
  if(!Number.isFinite(days)||days<0||days>7)return;
  actions.push({key:"preparation:"+key,kind:"preparation",date,title:tripTitle(trip),detail,priority:days<=1?1:days<=3?2:3,stage:"upcoming",days,notify:[7,3,1,0].includes(days),target:{type:"trip",id:trip.id,tab},url:"https://promo.travelfrontiers.pt/admin/crm?tf_action=trip&tf_id="+encodeURIComponent(trip.id)+"&tf_tab="+tab});
 };
 for(const s of services){
  const trip=active.get(s.trip_id);
  if(!trip||!["flight","accommodation"].includes(s.service_type)||!dateValid(s.starts_on))continue;
  if(s.service_type==="flight"&&s.departure_at&&Date.parse(s.departure_at)<=Date.parse(now))continue;
  const state=s.booking?.status||"pending";
  if(!Object.hasOwn(labels,state))continue;
  const title=String(s.title||"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,100);
  add(trip,s.id,s.starts_on,(s.service_type==="flight"?"Voo":"Alojamento")+(title?" · "+title:"")+" — "+labels[state]+". Rever reserva.",s.service_type==="flight"?"flights":"hotels");
 }
 const paid=new Map(finance.map(f=>[f.trip_id,f]));
 const done=new Set(tasks.filter(t=>t.completed).map(t=>t.id));
 const existingTask=new Set(tasks.filter(t=>!t.completed&&t.due_at&&Number.isFinite(Date.parse(t.due_at))&&delta(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Lisbon",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t.due_at)))<=2&&/roteiro|itinerário/i.test(t.title||"")).map(t=>t.trip_id));
 const sent=new Set(emails.filter(e=>e.template_key==="booking"&&e.state==="sent").map(e=>e.trip_id));
 const uncertain=new Set(emails.filter(e=>e.template_key==="booking"&&["uncertain","sending"].includes(e.state)).map(e=>e.trip_id));
 for(const trip of active.values()){
  if(!dateValid(trip.departure_date)||delta(trip.departure_date)<0||delta(trip.departure_date)>7||!(Number(paid.get(trip.id)?.customer_net)>0))continue;
  if(!sent.has(trip.id))add(trip,trip.id+":booking",trip.departure_date,uncertain.has(trip.id)?"Envio pós-contratual por confirmar. Rever comunicações; não reenviar sem verificar.":"Email pós-contratual sem envio registado. Rever comunicações.","communications");
  if(!done.has(deliveryIds[trip.id])&&!existingTask.has(trip.id))add(trip,trip.id+":itinerary",trip.departure_date,"Roteiro sem entrega registada no CRM. Rever preparação e entrega.","communications");
 }
 return actions.sort((a,b)=>a.priority-b.priority||a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
}
export function includeNewPreparations(actions,seen=[]){
 const previous=new Set(seen);
 return actions.map(a=>(a.kind==="preparation"||a.kind==="contact")&&!previous.has(a.key+":"+a.date)?{...a,notify:true}:a);
}
export function commandMessage(actions,today,command){
 const selected=actions.filter(a=>command==="payments"?a.kind==="payment":command==="commissions"?a.kind==="commission":command==="today"?a.kind!=="commission"&&a.days<=0:a.kind!=="commission"&&a.days<=7);
 const labels={payments:"Pagamentos pendentes",commissions:"Comissões a rever",today:"Ações para hoje e em atraso",week:"Próximos 7 dias e atrasos"};
 const name=labels[command]||"Operações";
 if(!selected.length)return "<b>Travel Frontiers · "+name+"</b>\n"+today.split("-").reverse().join("/")+"\n\nNenhuma ação pendente neste âmbito.";
 const ordered=[...selected].sort((a,b)=>a.priority-b.priority||a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
 let summary="";
 if(command==="payments"){
   const sums=new Map();for(const a of selected){if(Number.isFinite(a.amount)&&a.currency)sums.set(a.currency,(sums.get(a.currency)||0)+Math.round(a.amount*100));}
   summary="\n\nTotal pendente (prestações): "+Array.from(sums,([currency,cents])=>new Intl.NumberFormat("pt-PT",{style:"currency",currency}).format(cents/100)).join(" · ");
 }
 return makeMessage(ordered.map(a=>({...a,notify:true})),today,false,name).text+summary;
}
export function authorizedTelegramCommand(update,chat,nowSeconds){
 const m=update?.message;
 if(!m||m.chat?.type!=="private"||String(m.chat.id)!==chat||String(m.from?.id)!==chat||m.from?.is_bot||!Number.isSafeInteger(update.update_id)||update.update_id<0||typeof m.text!=="string"||!Number.isFinite(m.date)||m.date<nowSeconds-600||m.date>nowSeconds+60)return null;
 const match=/^\/(start|help|today|week|payments|commissions)(?:@[A-Za-z0-9_]+)?\s*$/i.exec(m.text.trim());
 return match?match[1].toLowerCase():null;
}
