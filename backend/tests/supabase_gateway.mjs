// Local PostgreSQL only. Provision templates in a fresh disposable cluster first.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {handle} from '../../integrations/supabase/askbase-v1/gateway.mjs';

const proc=spawn('backend/.venv/bin/python',['backend/tests/supabase_sql.py'],{stdio:['pipe','pipe','inherit']});
const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
async function query(sql,args=[]) {
  proc.stdin.write(JSON.stringify([sql,args])+'\n');
  const reply=JSON.parse((await lines.next()).value);
  if(reply.error) throw Object.assign(new Error(reply.error),{code:reply.error});
  return reply;
}
async function transaction(c,run) {
  try {
    await query('begin');
    await query('set local role '+c.role);
    await query('set local search_path=pg_catalog');
    const result=await run(query);
    await query('commit');
    return result;
  } catch(error) {
    await query('rollback');
    throw error;
  }
}
const config={org:'org1',role:'askbase_gateway',database:'postgres',project:'https://example.supabase.co',
  binding:'one',secret:'ab1_'+'1'.repeat(64),rules:[]};
const other={...config,role:'gateway_empty',org:'org2',binding:'two',secret:'ab1_'+'2'.repeat(64),rules:[]};
async function post(payload,c=config,secret=c.secret,status=200) {
  const body=JSON.stringify({protocol:1,org:c.org,project:c.project,...payload});
  const response=await handle(new Request('https://example.test',{method:'POST',body,
    headers:{'content-type':'application/json','content-length':String(body.length),
      authorization:'Bearer '+secret,'x-askbase-binding':c.binding}}),[config,other],transaction);
  const json=await response.json();
  assert.equal(response.status,status,JSON.stringify(json));
  return json.data;
}
async function run() {
  const [ids]=await query("select 'askbase.complaints'::regclass::oid::text as complaints, 'askbase.available_slots'::regclass::oid::text as slots,'askbase.reserve_slot(text,text)'::regprocedure::oid::text as rpc");
  await query('commit');
  config.rules=[
    {id:ids.complaints,name:'complaints',revision:'1',action:'insert',inputs:['category','description'],outputs:['reference'],public:true},
    {id:ids.complaints,name:'complaints',revision:'1',action:'update',inputs:['status'],filters:['reference'],outputs:['status']},
    {id:ids.complaints,name:'complaints',revision:'1',action:'count',filters:['status']},
    {id:ids.slots,name:'available_slots',revision:'1',action:'select',outputs:['code','starts_at'],filters:['code'],public:true},
    {id:ids.rpc,name:'reserve_slot',revision:'1',action:'rpc',inputs:['slot_code','email'],outputs:['reference'],public:true}];
  if (process.argv[2]==='bridge') {
    const {body,headers,org}=JSON.parse(readFileSync(0,'utf8'));
    Object.assign(config,{org,binding:'tenant-one',secret:'ab1_'+'0'.repeat(64),
      project:'https://abcdefghijklmnopqrst.supabase.co'});
    const response=await handle(new Request('https://example.test',{method:'POST',body,headers}),[config],transaction);
    console.log(JSON.stringify({status:response.status,body:await response.json()}));
    return;
  }
  await post({op:'inspect'},other,config.secret,403);
  await post({op:'inspect',org:'org2'},config,config.secret,403);
  assert.equal((await post({op:'inspect'},other)).count,0);
  other.role=config.role;
  await post({op:'inspect'},config,config.secret,403);
  other.role='gateway_empty';
  await assert.rejects(transaction(other,q=>q('select reference from askbase.complaints')),/42501/);
  await assert.rejects(transaction(config,q=>q('select contact from askbase.slots')),/42501/);
  await assert.rejects(transaction(config,q=>q("delete from askbase.complaints")),/42501/);
  const {objects,revision}=await post({op:'discover'});
  assert.deepEqual(await post({op:'discover',if_revision:revision}),{revision,unchanged:true});
  assert.equal(objects.length,5);
  const [insert,update,count,select,rpc]=objects;
  const action={op:'execute',target:insert,fields:['reference'],values:{category:'Demo',description:'Hi'},
    audience:'public',operation:'b'.repeat(32),limit:5,filters:[],request_id:'a'.repeat(32)};
  await post({...action,fields:['description']},config,config.secret,422);
  await post({...action,op:'validate'});
  assert.equal((await query('select count(*) as n from askbase.complaints'))[0].n,0);
  await query('commit');
  const result=await post(action);
  assert.equal((await post(action)).status,'duplicate');
  assert.deepEqual(await post({op:'receipt',request_id:action.request_id}),result);
  const staff={...action,audience:'workspace',values:{},fields:[],filters:[{name:'status',op:'eq',value:'open'}],target:count};
  assert.equal((await post(staff)).rows[0].count,1);
  const change={...staff,target:update,values:{status:'closed'},fields:['status'],request_id:'e'.repeat(32),
    filters:[{name:'reference',op:'eq',value:result.rows[0].reference}]};
  await post({...change,filters:[]},config,config.secret,422);
  await post({...change,audience:'public'},config,config.secret,403);
  assert.equal((await post(change)).rows[0].status,'closed');
  const slots={...action,target:select,fields:['code'],values:{},filters:[{name:'code',op:'eq',value:'ABC'}]};
  config.rules[1].inputs.push('gone');
  assert.equal((await post({op:'discover'})).objects.length,4);
  await post(change,config,config.secret,409);
  assert.equal((await post(slots)).rows.length,1);
  config.rules[1].inputs.pop();
  const book={...action,target:rpc,values:{slot_code:'ABC',email:'test@example.invalid'},request_id:'c'.repeat(32)};
  assert.ok((await post(book)).rows[0].reference);
  await post({...book,request_id:'d'.repeat(32)},config,config.secret,409);
  assert.equal((await post(slots)).rows.length,0);
  console.log('Passed both bindings, denied grants, all five actions, duplicate, receipt and slot conflict');
}
try { await run(); } finally { proc.stdin.end(); }
