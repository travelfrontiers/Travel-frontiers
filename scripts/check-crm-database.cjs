// Disposable PostgreSQL instance. Never opens a connection to Supabase.
const {PGlite}=require("@electric-sql/pglite");
const {readFileSync}=require("node:fs");
const assert=require("node:assert/strict");
async function run(){
 const db=new PGlite();
 try{
  await db.exec(`
   create table crm_leads(id int primary key);
   create table crm_emails(lead_id int references crm_leads(id) on delete cascade, kind text);
   insert into crm_leads values(1),(2),(3);
   insert into crm_emails values(1,'sent'),(2,'reply');
   create table crm_trips(id uuid primary key default gen_random_uuid(),destination text,archived_at timestamptz,status text);
   create table crm_trip_services(id uuid primary key default gen_random_uuid(),trip_id uuid,service_type text,
    title text, service_status text,finance_version int default 0,booking jsonb,departure_at timestamptz,starts_on date,
    sale_price numeric,net_cost numeric,service_commission numeric,service_adjustment numeric,finance_currency text,
    finance_basis text,finance_quantity int,commission_method text,finance_source text,updated_at timestamptz);
   create table crm_trip_tasks(id uuid primary key default gen_random_uuid(),trip_id uuid,source_service_id uuid,title text,
    completed boolean default false,reminder_sent_at timestamptz,due_at timestamptz,reminder_claimed_at timestamptz,reminder_claim_token uuid);
   create table crm_service_finance_history(trip_id uuid,service_id uuid,action text,snapshot jsonb);
   insert into crm_trips(status) values ('confirmed');
   insert into crm_trip_services(trip_id,service_type,service_status) select id,'insurance','completed' from crm_trips;
  `);
  await db.exec(readFileSync("supabase/migrations/20261220151500_crm_review_safeguards.sql","utf8"));
  for(const id of [1,2])await assert.rejects(db.query("delete from crm_leads where id=$1",[id]),error=>["23001","23503"].includes(error.code));
  await db.exec("delete from crm_leads where id=3");
  assert.equal((await db.query("select * from crm_emails")).rows.length,2);
  assert.equal((await db.query("select commission_paid_on from crm_trip_services")).rows[0].commission_paid_on,null);
  await db.exec(`
   create trigger finance after update on crm_trip_services for each row execute function crm_record_service_finance();
   select crm_save_service_finance(id,trip_id,0,'{"service_status":"completed","commission_paid_on":"2026-11-28"}') from crm_trip_services;
   select crm_save_service_finance(id,trip_id,1,'{"service_status":"completed"}') from crm_trip_services;
   select crm_save_service_finance(id,trip_id,2,'{"service_status":"confirmed"}') from crm_trip_services;
   insert into crm_trip_services(trip_id,service_type,title,departure_at,booking)
    select id,'flight',label,now()+hours*interval '1 hour',jsonb_build_object('status',state) from crm_trips
    cross join (values('short',22,'confirmed'),('later',48,'confirmed'),('past',-1,'confirmed'),('cancelled',19,'cancelled'),
     ('open',40,'confirmed')) as f(label,hours,state);
   insert into crm_trip_tasks(trip_id,source_service_id,title,due_at)
    select trip_id,id,title,now()+case when title='open' then interval '-1 minute' else interval '3 hours' end
    from crm_trip_services where service_type='flight';
  `);
  assert.deepEqual((await db.query("select snapshot->>'commission_paid_on' as day from crm_service_finance_history order by snapshot->>'version'")).rows.map(r=>r.day),["2026-11-28","2026-11-28",null]);
  const claim=async()=>(await db.query("select title from crm_claim_checkin_reminders(gen_random_uuid()) order by title")).rows.map(r=>r.title);
  assert.deepEqual(await claim(),["open","short"]);
  assert.deepEqual(await claim(),[]);
  console.log("PostgreSQL: linked email, dated receipts, history and check-in windows passed");
 }finally{await db.close();}
}
run().catch(e=>{console.error(e.message,e.detail,e.where);process.exitCode=1;});
