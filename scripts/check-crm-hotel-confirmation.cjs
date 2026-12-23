const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const id='12345678-1234-4123-8123-123456789abc', tripId='12345678-1234-4123-8123-123456789abd';
const booking={status:'requested',room:'Double',board:'HB',email:'hotel@example.invalid',confirmed_on:'2026-01-01',drive_url:'https://drive.google.com/test'};
const fixed='2027-07-14T23:15:00Z';
class Clock extends Date { constructor(...args){super(...(args.length?args:[fixed]));} }
let current={id,trip_id:tripId,service_type:'accommodation',updated_at:'2027-07-10T00:00:00Z',booking,crm_trips:{status:'confirmed',archived_at:null}};
let authorized=true, calls=[], conflict=false, fail=false;
const fetchStub=async(url,init)=>{
  const q=new URL(url).searchParams;calls.push({q,init});
  if(fail)return {ok:false};
  if(!init.method)return {ok:true,json:async()=>current?[current]:[]};
  assert.equal(init.method,'PATCH');
  const patch=JSON.parse(init.body);
  return {ok:true,json:async()=>conflict?[]:[{...current,...patch,crm_trips:undefined}]};
};
const jsx=(type,props)=>({type,props});
function load(file){
  const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  const mod={exports:{}};
  function req(name){
    if(name==='next/server')return {NextResponse:{json:(body,options={})=>({status:options.status||200,body,headers:options.headers})}};
    if(name==='@/lib/crm-api')return {isAuthorizedStudioUser:async()=>authorized,supabaseAdminConfig:()=>({url:'https://db.example.invalid',headers:{apikey:'fake'}})};
    if(name==='react/jsx-runtime')return {jsx,jsxs:jsx};
    if(name==='@/lib/crm-office-types')return {officeButton:'button',officeSecondary:'secondary',officeInput:'input'};
    if(name==='@/lib/crm-nas-client')return {nasIdFromUrl:()=>null,legacyDriveIdFromUrl:()=>null};
    if(name==='./crm-booking-fields')return {CrmBookingFields:()=>null};
    if(name==='./crm-stored-document')return {default:()=>null};
    if(name.startsWith('@/'))return load('src/'+name.slice(2)+'.ts');
    if(name.startsWith('.'))return load(path.join(path.dirname(file),name+'.ts'));
    return require(name);
  }
  new Function('require','module','exports','fetch','Date',code)(req,mod,mod.exports,fetchStub,Clock);
  return mod.exports;
}
const flat=node=>Array.isArray(node)?node.flatMap(flat):node&&typeof node==='object'?[node,...flat(node.props?.children)]:[node];
(async()=>{
 const {PATCH}=load('src/app/api/crm/trip-services/route.ts');
 const payload={action:'confirm-hotel',id,trip_id:tripId};
 const request=body=>({json:async()=>body});
 authorized=false; assert.equal((await PATCH(request(payload))).status,401); assert.equal(calls.length,0); authorized=true;
 assert.equal((await PATCH(request({...payload,trip_id:'bad'}))).status,400);assert.equal(calls.length,0);
 const original=current;
 const result=await PATCH(request(payload));assert.equal(result.status,200);assert.equal(calls.length,2);
 const patch=calls[1];assert.equal(patch.q.get('id'),'eq.'+id);assert.equal(patch.q.get('trip_id'),'eq.'+tripId);assert.equal(patch.q.get('service_type'),'eq.accommodation');assert.equal(patch.q.get('updated_at'),'eq.'+original.updated_at);
 assert.deepEqual(JSON.parse(patch.init.body),{booking:{...booking,status:'confirmed',confirmed_on:'2027-07-15'},updated_at:'2027-07-14T23:15:00.000Z'});
 assert.match(result.headers['Cache-Control'],/no-store/);
 for(const row of [{...original,booking:{status:'cancelled'}},{...original,crm_trips:{status:'cancelled',archived_at:null}},{...original,crm_trips:{status:'confirmed',archived_at:fixed}},{...original,crm_trips:{status:'completed',archived_at:null}}]){
  current=row;calls=[];assert.equal((await PATCH(request(payload))).status,409);assert.equal(calls.length,1);
 }
 current={...original,booking:{...booking,status:'confirmed'}};calls=[];assert.equal((await PATCH(request(payload))).status,200);assert.equal(calls.length,1);
 current=null;calls=[];assert.equal((await PATCH(request(payload))).status,404);assert.equal(calls.length,1);
 current=original;calls=[];conflict=true;assert.equal((await PATCH(request(payload))).status,409);conflict=false;
 fail=true;calls=[];assert.equal((await PATCH(request(payload))).status,502);assert.equal(calls.length,1);fail=false;
 const {CrmOperationalServices}=load('src/components/crm-operational-services.tsx');
 let clicked;const hotel={...original,title:'Hotel de teste',provider:null,reference:'ref',starts_on:'2027-07-18',ends_on:'2027-07-20',details:null};
 const tree=(items,type='accommodation',saving=false,onConfirmHotel=service=>{clicked=service.id})=>CrmOperationalServices({authorizedFetch:()=>{},type,items,tasks:[],saving,now:Date.parse(fixed),onSave(){},onDelete(){},onCheckin(){},finance(){return null},onConfirmHotel});
 const button=nodes=>flat(nodes).find(n=>n?.type==='button'&&n.props.children==='Confirmar reserva');
 assert.ok(button(tree([hotel])));button(tree([hotel])).props.onClick();assert.equal(clicked,id);
 assert.equal(button(tree([hotel],'accommodation',true)).props.disabled,true);
 assert.equal(button(tree([{...hotel,booking:{status:'confirmed'}}])),undefined);
 assert.equal(button(tree([{...hotel,booking:{status:'cancelled'}}])),undefined);
 assert.equal(button(tree([{...hotel,service_type:'flight'}],'flight')),undefined);
 const alerts=load('src/lib/crm-trip-alerts.ts').bookingAlerts;const trip={id:tripId,status:'confirmed',archived_at:null,departure_date:null,return_date:null,tasks:[],services:[hotel]};
 assert.equal(alerts(trip,'2027-07-15',Date.parse(fixed)).length,1);
 assert.equal(alerts({...trip,services:[{...hotel,booking:{status:'confirmed'}}]},'2027-07-15',Date.parse(fixed)).length,0);
 console.log('OK: confirmation in one click; Lisbon date; only booking state/date; archived and cancelled protected; conflicts; alert disappears.');
})().catch(err=>{console.error(err);process.exitCode=1;});
