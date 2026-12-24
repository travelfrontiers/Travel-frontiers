// Test the real triggers and foreign keys in an isolated, in-memory database.
const {PGlite} = require('@electric-sql/pglite');
const {pgcrypto} = require('@electric-sql/pglite/contrib/pgcrypto');
const {readFileSync,readdirSync} = require('node:fs');
const assert = require('node:assert/strict');

async function run() {
  const db = new PGlite({extensions:{pgcrypto}});
  const rows = async sql => (await db.query(sql)).rows;
  try {
    await db.exec('create role anon; create role authenticated; create role service_role;');
    // Supabase supplies this catalogue in production. No storage service in PGlite.
    await db.exec('create schema storage; create table storage.buckets(id text,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);');
    for (const file of readdirSync('supabase/migrations').sort()) {
      if (!file.endsWith('.sql') || file > '20261223220000_crm_request_retention.sql') continue;
      try { await db.exec(readFileSync('supabase/migrations/'+file,'utf8')); }
      catch (e) { console.error(file); throw e; }
    }
    const clean = async (apply='') => (await rows(`select tf_retention.cleanup_requests(${apply}) result`))[0].result;
    await db.exec(`
      insert into crm_clients(full_name,email,phone,internal_notes) values
        ('Existing','existing@example.invalid','123','unchanged'),
        ('Erasure','erase@example.invalid','999',null);
      insert into crm_leads(full_name,email,status,created_at,updated_at,notes,source)
        select name,name||'@example.invalid',stage,now()-interval '8 months',now()-interval '7 months','never retain','manual'
        from (values ('fresh','new'),('newer','new'),('open','new'),('preparing','quote_preparing'),
        ('sent','quote_sent'),('waiting','awaiting_reply'),('closed','lost'),('winner','won'),
        ('future','new'),('today','lost'),('proposal','lost'),('trip','lost'),('email','lost'),
        ('existing','lost'),('linked','lost'),('erase','lost'),('anon','lost'),('phone','lost'),
        ('phone','lost'),('recent_activity','lost'),('archive','lost')) x(name,stage);
      update crm_leads set phone='+351 111',email=null where full_name='phone';
      update crm_leads set email=' Removed-123@privacy.invalid ' where full_name='anon';
      update crm_leads set email=' EXISTING@EXAMPLE.INVALID ' where full_name='existing';
      update crm_leads set client_id=(select id from crm_clients where full_name='Existing') where full_name='linked';
      update crm_leads set follow_up_date=(now() at time zone 'Europe/Lisbon')::date + (full_name='future')::int
        where full_name in ('future','today');
      update crm_leads set updated_at=now()-interval '5 months' where full_name='fresh';
      update crm_leads set updated_at=now() where full_name='newer';
      update crm_leads set archived_at=now() where full_name='archive';
      insert into crm_proposals(lead_id,title) select id,'Test' from crm_leads where full_name='proposal';
      insert into crm_trips(lead_id,destination) select id,'Test' from crm_leads where full_name='trip';
      insert into crm_emails(lead_id,direction,state,internet_message_id,sender,recipient,subject,body)
        select id,'out','sent','message','from','to','subject','body' from crm_leads where full_name='email';
      select crm_delete_client(id) from crm_clients where full_name='Erasure';
      update crm_activity set created_at=now()-interval '7 months' where lead_id in
        (select id from crm_leads where full_name<>'recent_activity');
    `);
    const snapshot=()=>rows('select id,full_name,phone,email,internal_notes from crm_clients order by full_name');
    const before=await snapshot();
    assert.deepEqual(await clean(),{dry_run:true,eligible:11,deleted:0,contacts_created:0});
    assert.deepEqual(await snapshot(),before);
    await db.exec('begin');
    const expected={dry_run:false,eligible:11,deleted:11,contacts_created:6};
    assert.deepEqual(await clean('true'),expected);
    await db.exec('rollback');
    assert.deepEqual(await snapshot(),before);
    assert.deepEqual(await clean('true'),expected);
    const keep=(await rows('select full_name from crm_leads order by full_name')).map(l=>l.full_name);
    assert.deepEqual(keep,['archive','email','fresh','future','newer','proposal','recent_activity','today','trip','winner']);
    const after=await snapshot();
    assert.deepEqual(after.find(x=>x.full_name==='Existing'),before[0]);
    assert.deepEqual(after.map(x=>x.full_name).sort(),['Existing','closed','open','phone','preparing','sent','waiting']);
    assert.equal(after.filter(x=>x.internal_notes).length,1);
    assert.deepEqual(await clean('true'),{dry_run:false,eligible:0,deleted:0,contacts_created:0});
    for(const role of ['anon','authenticated','service_role']){
      await db.exec('set role '+role);
      await assert.rejects(clean('true'),e=>e.code==='42501');
      await db.exec('reset role');
    }
    console.log('Retention passed: dry run, rollback, protected records, contacts, erasures, idempotency and grants.');

  } finally { await db.close(); }
}
run().catch(e=>{ console.error(e.message,e.detail,e.where);process.exitCode=1; });
