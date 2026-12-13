import {addDays,lisbonDay} from "./crm-calendar";
import {contactTask} from "./crm-dashboard";
import {rows} from "./crm-office-api";

export type CustomerEvent={id:string;trip_id:string;date:string;tab:"communications"|"posttrip";title:string};


export async function customerEvents(config:Parameters<typeof rows>[0],today:string){
  const [contacts,replies]=await Promise.allSettled([
    rows<{trip_id:string;submitted_at:string}>(config,"crm_post_trip",new URLSearchParams({select:"trip_id,submitted_at",contact_requested:"eq.true",submitted_at:"not.is.null",order:"submitted_at.desc,trip_id"})),
    rows<{trip_id:string;occurred_at:string;id:string}>(config,"crm_emails",new URLSearchParams({
      select:"trip_id,occurred_at,id",direction:"eq.in",template_key:"eq.precontract",state:"eq.received",trip_id:"not.is.null",
      occurred_at:"gte."+addDays(today,-7),order:"occurred_at.desc,id.desc"
    }))
  ]);
  const events:CustomerEvent[]=[];
  if(contacts.status==="fulfilled")for(const c of contacts.value){
    events.push({id:"contact-"+c.trip_id,trip_id:c.trip_id,date:lisbonDay(c.submitted_at),title:contactTask,tab:"posttrip"});
  }
  const seen=new Set<string>();
  if(replies.status==="fulfilled")for(const r of replies.value){
    const date=lisbonDay(r.occurred_at);
    if(date>today||date<addDays(today,-6)||seen.has(r.trip_id))continue;
    seen.add(r.trip_id);
    events.push({id:"reply-"+r.id,trip_id:r.trip_id,date,title:"Resposta recente ao pré-contratual",tab:"communications"});
  }
  return {events,partial:contacts.status==="rejected"||replies.status==="rejected"};
}
