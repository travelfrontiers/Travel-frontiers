export function buildActions({today,now,payments,leads,proposals,trips,tasks,services}){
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
 const url=(type,id,tab,taskId)=>"https://promo.travelfrontiers.pt/admin/crm?"+Object.entries({tf_action:type,tf_id:id,...(tab?{tf_tab:tab}:{}),...(taskId?{tf_task:taskId}:{})}).map(([k,v])=>encodeURIComponent(k)+"="+encodeURIComponent(v)).join("&");
 const add=(kind,id,date,title,detail,priority,target,stage,extra={})=>output.push({key:kind+":"+id,kind,date,title,detail,priority,stage,target,url:url(target.type,target.id,target.tab,target.taskId),...extra});
 for(const p of payments){
   if(!liveTrip(tripMap.get(p.trip_id))||!dateValid(p.due_on)||p.amount_remaining==null||!Number.isFinite(Number(p.amount_remaining))||Number(p.amount_remaining)<=0)continue;
   const d=delta(p.due_on);if(d>7)continue;
   add("payment",p.id,p.due_on,clean(p.destination||tripMap.get(p.trip_id)?.destination),"Pagamento pendente: "+money(Number(p.amount_remaining),p.currency),d<=0?1:d<=2?2:3,{type:"trip",id:p.trip_id,tab:"payments"},d<0?"overdue":d===0?"today":"upcoming",{amount:Number(p.amount_remaining),currency:p.currency,days:d,notify:[7,2,0,-1].includes(d)||(monday&&d< -1)});
 }
 const scheduled=new Map();
 for(const l of leads){
   if(!activeLead(l)||!dateValid(l.follow_up_date))continue;
   const d=delta(l.follow_up_date);if(d>2)continue;
   add("followup",l.id,l.follow_up_date,clean(l.destination,"Pedido de viagem"),"Rever contacto agendado; consultar comunicações antes de enviar.",d<=0?2:3,{type:"lead",id:l.id},d<0?"overdue":d===0?"today":"upcoming",{days:d,notify:d===0||d===-1||(monday&&d< -1)});
   scheduled.set(l.id,d);
 }
 for(const p of proposals){
   if(p.status!=="sent"||!dateValid(p.valid_until)||p.trip_id&&!liveTrip(tripMap.get(p.trip_id))||p.lead_id&&!activeLead(leadMap.get(p.lead_id)))continue;
   const d=delta(p.valid_until);if(d>2||d< -1)continue;
   if(p.lead_id&&scheduled.has(p.lead_id)&&scheduled.get(p.lead_id)<=0&&d>0)continue;
   add("proposal",p.id,p.valid_until,clean(p.destination||tripMap.get(p.trip_id)?.destination,"Proposta"),"Rever validade da proposta enviada.",d<=0?2:3,{type:"proposal",id:p.id},d<0?"overdue":d===0?"today":"upcoming",{days:d,notify:[2,0,-1].includes(d),version:p.current_version});
 }
 for(const t of tasks){
   const trip=tripMap.get(t.trip_id);
   if(!liveTrip(trip)||t.completed||!t.due_at||!Number.isFinite(Date.parse(t.due_at)))continue;
   const date=day(t.due_at),d=delta(date);
   if(t.source_service_id){
     const s=serviceMap.get(t.source_service_id);
     if(!activeTrip(trip)||!s||s.trip_id!==trip.id||s.service_type!=="flight"||s.booking?.status==="cancelled"||Date.parse(t.due_at)>Date.parse(now))continue;
     if(s.departure_at?Date.parse(s.departure_at)<=Date.parse(now):!dateValid(s.starts_on)||s.starts_on<=today)continue;
     add("checkin",t.id,date,clean(trip.destination),s.booking?.checkin_local?"Rever check-in: horário registado; confirmar na companhia.":"Rever check-in: abertura estimada; confirmar na companhia.",1,{type:"trip",id:trip.id,tab:"flights"},"due",{days:d,notify:false,existingReminder:true});
   }else{
     if(d>2)continue;
     add("task",t.id,date,clean(trip.destination),clean(t.title,"Rever tarefa pendente"),d<=0?2:3,{type:"trip",id:trip.id,tab:"tasks",taskId:t.id},d<0?"overdue":d===0?"today":"upcoming",{days:d,notify:d===0||d===-1||(monday&&d< -1)});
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
export function makeMessage(actions,today,legacyClaimed){
 const eligible=actions.filter(a=>a.notify&&!(legacyClaimed&&a.kind==="payment"&&[7,0,-1].includes(a.days)));
 if(!eligible.length)return {text:"",count:0,shown:0,payments:[]};
 const escape=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
 const heading="Travel Frontiers · Operações\n"+today.split("-").reverse().join("/")+" · "+eligible.length+" ação(ões)\n";
 const sections=[],payments=[];let length=heading.length+250;
 for(const a of eligible){
   const when=a.days===0?"Hoje":a.days<0?"Em atraso há "+Math.abs(a.days)+" dia(s)":"Daqui a "+a.days+" dia(s)";
   const line="\n"+(a.priority===1?"🔴":a.priority===2?"🟠":"📅")+" <b>"+escape(a.title)+"</b> · "+when+"\n"+escape(a.detail)+"\n<a href=\""+escape(a.url)+"\">Abrir ficha</a>\n";
   if(length+line.length>3800)break;
   sections.push(line);length+=line.length;
   const fingerprint=paymentFingerprint(a);if(fingerprint)payments.push(fingerprint);
 }
 const omitted=eligible.length-sections.length;
 return {text:heading+sections.join("")+(omitted?"\n+"+omitted+" ações · <a href=\"https://promo.travelfrontiers.pt/admin/crm\">Consultar CRM</a>":""),count:eligible.length,shown:sections.length,payments};
}
