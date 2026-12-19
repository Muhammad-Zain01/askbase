import {authorize, catalog, ident, requireValid as check} from './catalog.mjs';

const operators = new Map(Object.entries({eq:'=',gt:'>',gte:'>=',lt:'<',lte:'<='}));
const encoder = new TextEncoder();
const bytes = value => encoder.encode(JSON.stringify(value));
async function digest(value) {
  const hash = await crypto.subtle.digest('SHA-256',bytes(value));
  return Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('');
}
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
function scalar(value,c) {
  if (c.type==='integer') return Number.isSafeInteger(value);
  if (c.type==='number') return Number.isFinite(value);
  if (c.type==='boolean') return typeof value==='boolean';
  if (typeof value!=='string' || value.length>500 || /\p{Cc}/u.test(value)) return false;
  switch(c.type) {
    case 'text': return true;
    case 'enum': return c.choices.includes(value);
    case 'decimal': return /^-?\d{1,30}(\.\d{1,18})?$/.test(value);
    case 'uuid': return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
    case 'date': return /^\d{4}-\d\d-\d\d$/.test(value);
    case 'timestamp': return /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,6})?)?(Z|[+-]\d\d:\d\d)$/.test(value);
    default: return false;
  }
}

function build(o, request) {
  const {target, fields, values, filters, order, limit, audience}=request;
  check(['public','workspace'].includes(audience) && (audience!=='public' || o.public),'revoked');
  const column = name=>o.columns.find(c=>c.name===name);
  for (const key of ['name','id','kind','action','revision','public']) check(o[key]===target[key],'stale');
  for (const c of target.columns) check(column(c.name) && Object.keys(column(c.name)).every(k=>same(c[k],column(c.name)[k])),'stale');
  const approved=(name,flag)=>target.columns.some(c=>c.name===name && c[flag]);
  const action=o.action, table='askbase.'+ident(o.name);
  const write=!['select','count'].includes(action);
  check(fields.length<=20 && new Set(fields).size===fields.length && fields.every(f=>approved(f,'output')));
  check(action==='select' ? fields.length : action!=='count' || !fields.length);
  check(Number.isInteger(limit) && limit>=1 && limit<=20);
  const params=[];
  function bind(name,value) {
    check(scalar(value,column(name)));
    params.push(value);
    return '$'+params.length;
  }
  const names=Object.keys(values);
  check(names.every(n=>approved(n,'input')) && (write ? names.length : !names.length));
  check(o.columns.every(c=>!c.required || names.includes(c.name)),'stale');
  check(filters.length<=12 && (!write || action==='update' || !filters.length));
  const conditions=filters.map(({name,op,value})=>{
    check(approved(name,'filter') && operators.has(op));
    check(op==='eq' || ['date','timestamp','number','integer','decimal'].includes(column(name).type));
    return ident(name)+operators.get(op)+bind(name,value);
  });
  if (action==='update') check(filters.some(f=>f.op==='eq' && column(f.name).unique));
  if (action==='count' || (action==='select' && audience==='public')) check(conditions.length);
  const where=conditions.length?' where '+conditions.join(' and '):'';
  const select=fields.map(f=>ident(f)+(['decimal','timestamp','date','integer'].includes(column(f).type)?'::text as '+ident(f):'')).join(',');
  const returning=select?' returning '+select:' returning 1 as ok';
  let sql;
  if (action==='select') {
    if(order) check(fields.includes(order));
    const sorted=[...new Set([order,...fields].filter(Boolean))].map(name=>table+'.'+ident(name));
    sql=`select ${select} from ${table}${where} order by ${sorted.join(',')} limit ${limit+1}`;
  } else if(action==='count') {
    sql=`select count(*)::text as count from ${table}${where}`;
  } else if(action==='insert') {
    sql=`insert into ${table} (${names.map(ident)}) values (${names.map(n=>bind(n,values[n]))})${returning}`;
  } else if(action==='update') {
    sql=`update ${table} set ${names.map(n=>ident(n)+'='+bind(n,values[n]))}${where}${returning}`;
  } else {
    sql=`select ${select || '1 as ok'} from ${table}(${names.map(n=>ident(n)+'=>'+bind(n,values[n]))}) limit 2`;
  }
  return {sql,params,write,column};
}

async function gateway(query,config,r) {
  await authorize(query,config);
  const key=[config.binding,r.request_id];
  const receipt=async()=> (await query('select outcome from askbase_private.receipts where binding=$1 and request_id=$2',key))[0]?.outcome;
  if(r.op==='receipt') {
    check(/^[a-f0-9]{32}$/.test(r.request_id));
    return await receipt() ?? {status:'unknown'};
  }
  const objects=await catalog(query,config,r.op==='describe'?r:r.target);
  if (r.op==='inspect') return {count:objects.length,schema:'askbase'};
  if (r.op==='describe') {
    const target=objects.find(o=>o.id===r.id && o.action===r.action);
    check(target,'stale');
    return target;
  }
  if (r.op==='discover') {
    const revision=await digest(objects);
    const offset=r.offset??0;
    check(Number.isSafeInteger(offset) && offset>=0 && (!offset || revision===r.revision),'stale');
    if(!offset && !r.search && r.if_revision===revision) return {revision,unchanged:true};
    const list=objects.filter(o=>o.name.toLowerCase().includes((r.search??'').toLowerCase()));
    const page=[];
    for(const o of list.slice(offset,offset+100)) {
      if(bytes([...page,o]).length>500000) break;
      page.push(o);
    }
    check(page.length || offset>=list.length);
    return {revision,objects:page,total:list.length};
  }
  check(['validate','execute'].includes(r.op));
  const o=objects.find(x=>x.id===r.target.id && x.action===r.target.action);
  check(o,'stale');
  const {sql,params,write,column}=build(o,r);
  if(r.op==='validate') return {status:'valid'};
  if(write) {
    check(/^[a-f0-9]{32}$/.test(r.request_id) && /^[a-f0-9]{32}$/.test(r.operation));
    await query('select pg_advisory_xact_lock(hashtextextended($1,0))',[key.join('/')]);
    if(await receipt()) return {status:'duplicate'};
  }
  const rows=await query(sql,params);
  if(write) check(rows.length===1,'conflict');
  const more=rows.length>r.limit;
  const result={status:'completed',more,rows:rows.slice(0,r.limit).map(row=>{
    if(o.action==='count') {
      check(Number.isSafeInteger(Number(row.count)));
      return {count:Number(row.count)};
    }
    return Object.fromEntries(r.fields.map(f=>{
      const value=row[f], c=column(f);
      if(value===null) return [f,null];
      if(c.type==='integer') {
        check(Number.isSafeInteger(Number(value)));
        return [f,Number(value)];
      }
      if(c.type==='timestamp') return [f,new Date(value).toISOString()];
      return [f,value];
    }));
  })};
  check(bytes(result).length<500000 && (!write || bytes(result).length<=4096));
  if(write) await query('insert into askbase_private.receipts(binding,request_id,outcome) values ($1,$2,$3::jsonb)',[...key,JSON.stringify(result)]);
  return result;
}

export async function handle(request,bindings,transaction) {
  const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
  try {
    check(request.method==='POST' && request.headers.get('content-type')==='application/json');
    const token=request.headers.get('authorization')??'';
    const config=bindings.find(c=>c.binding===request.headers.get('x-askbase-binding'));
    check(config && /^Bearer ab1_[a-f0-9]{64}$/.test(token),'revoked');
    check(config.org && config.role && config.database && config.project && Array.isArray(config.rules),'revoked');
    for (const key of ['binding','role','secret']) {
      check(bindings.filter(b=>b[key]===config[key]).length===1,'revoked');
    }
    const actual=await digest(token.slice(7)), expected=await digest(config.secret);
    let different=0;
    for(let i=0;i<64;i++) different|=actual.charCodeAt(i)^expected.charCodeAt(i);
    check(!different,'revoked');
    const size=Number(request.headers.get('content-length'));
    check(size>0 && size<=131072);
    const r=await request.json();
    check(r.protocol===1 && r.org===config.org && r.project===config.project,'revoked');
    const data=await transaction(config,q=>gateway(q,config,r));
    return reply({protocol:1,binding:config.binding,project:config.project,org:config.org,data});
  } catch(e) {
    const code=['revoked','stale','invalid','conflict'].includes(e.message)?e.message:
      e.code==='23505'?'conflict':'unavailable';
    return reply({code},({revoked:403,stale:409,invalid:422,conflict:409,unavailable:503})[code]);
  }
}
