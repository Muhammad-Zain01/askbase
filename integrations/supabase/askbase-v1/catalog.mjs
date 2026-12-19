// Catalog queries run as the restricted principal. Only operator-approved OIDs can appear.
const relations = `
select c.oid::text as id, c.relname as name, c.relkind as kind,
  case when c.relkind='v' then md5(pg_get_viewdef(c.oid)) else '' end as signature,
  a.attname as field, t.typname as type, a.atttypmod as modifier,
  not a.attnotnull as nullable, a.atthasdef as fallback,
  (a.attgenerated<>'' or a.attidentity<>'') as generated,
  has_column_privilege(c.oid,a.attnum,'SELECT') as readable,
  has_column_privilege(c.oid,a.attnum,'INSERT') as insertable,
  has_column_privilege(c.oid,a.attnum,'UPDATE') as editable,
  exists(select from pg_index i where i.indrelid=c.oid and i.indisunique and i.indisvalid
    and i.indpred is null and i.indnkeyatts=1 and i.indkey[0]=a.attnum) as keyed,
  (select json_agg(enumlabel order by enumsortorder) from pg_enum where enumtypid=t.oid) as choices
from pg_class c join pg_attribute a on a.attrelid=c.oid join pg_type t on a.atttypid=t.oid
where c.relnamespace='askbase'::regnamespace and c.relkind in ('r','v')
 and c.relowner<>current_user::regrole and a.attnum>0 and not a.attisdropped
 and c.oid=any($1::oid[]) order by c.oid,a.attnum`;

const routines = `
select p.oid::text as id,p.proname as name,'f' as kind,md5(pg_get_functiondef(p.oid)) as signature,
 p.proargnames[n] as field,t.typname as type, 0 as modifier,
 p.proargmodes[n]='i' as argument, p.proargmodes[n]='t' as result
from pg_proc p cross join lateral generate_subscripts(p.proallargtypes,1) as n
join pg_type t on t.oid=p.proallargtypes[n]
where p.pronamespace='askbase'::regnamespace and p.prokind='f' and p.proretset and p.pronargdefaults=0
 and p.proowner<>current_user::regrole and p.oid=any($1::oid[]) and has_function_privilege(p.oid,'EXECUTE')
 and not exists(select from pg_proc q where q.pronamespace=p.pronamespace and q.proname=p.proname and q.oid<>p.oid)
 and not exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE')
order by p.oid,n`;

export function requireValid(condition, reason = 'invalid') {
  if (!condition) throw new Error(reason);
}
export function ident(name) {
  requireValid(typeof name === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,62}$/.test(name));
  return '"' + name + '"';
}
const types = new Map(Object.entries({text:'text',varchar:'text',uuid:'uuid',int2:'integer',int4:'integer',
  int8:'integer',float4:'number',float8:'number',numeric:'decimal',date:'date',timestamptz:'timestamp',bool:'boolean'}));
const protectedName = /(^|_)(owner|tenant|org|organization|account|user|role|permissions?|admin)(_|$)/i;

function describe(rule, rows) {
  const {id, name, kind, signature} = rows[0];
  const {action, inputs=[], outputs=[], filters=[]} = rule;
  requireValid(rule.name===name && rule.id===id && rule.revision && rows.length<=128,'stale');
  ident(name);
  const rpc = kind==='f';
  requireValid(rpc ? action==='rpc' : ['select','count',...(kind==='r'?['insert','update']:[])].includes(action));
  requireValid(!rule.public || ['select','insert','rpc'].includes(action));
  requireValid([inputs,outputs,filters].every(Array.isArray));
  const columns = [];
  for (const r of rows) {
    const input = inputs.includes(r.field), output = outputs.includes(r.field), filter = filters.includes(r.field);
    const required = rpc ? r.argument : action==='insert' && !r.nullable && !r.fallback && !r.generated;
    requireValid(!required || input,'stale');
    if (!input && !output && !filter) continue;
    ident(r.field);
    const type = r.choices ? 'enum' : types.get(r.type);
    requireValid(type && (!r.choices || r.choices.length<=32),'stale');
    if (rpc) requireValid(!filter && input===r.argument && output===r.result,'stale');
    else {
      requireValid(!(output || filter) || r.readable,'revoked');
      requireValid(!input || (!protectedName.test(r.field) && !r.generated &&
        ((action==='insert' && r.insertable && !r.keyed) || (action==='update' && r.editable && !r.keyed))), 'revoked');
    }
    columns.push({name:r.field,type,format:r.type+'_'+r.modifier,choices:r.choices??[],input,output,filter,
      required,unique:!!r.keyed,nullable:!!r.nullable,generated:!!r.generated,default:!!r.fallback});
  }
  for (const field of [...inputs,...outputs,...filters]) requireValid(columns.some(c=>c.name===field),'stale');
  requireValid(columns.length && (action!=='count' || filters.length));
  return {id, name, kind:rpc?'function':kind==='v'?'view':'table', action,
    revision:rule.revision+'_'+signature,public:rule.public===true,columns};
}

export async function authorize(query, config) {
  const [check] = await query(`select current_user as principal, current_database() as db,
    not (rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication)
    and has_schema_privilege('askbase','usage') and not has_schema_privilege('askbase','create')
    and not exists(select from pg_auth_members where member=r.oid) as safe
    from pg_roles r where rolname=current_user`);
  requireValid(check?.safe && check.principal===config.role && check.db===config.database,'revoked');
}

export async function catalog(query, config, target) {
  const rules = target ? config.rules.filter(r=>r.id===target.id && r.action===target.action) : config.rules;
  const objects=[];
  for (const rpc of [false,true]) {
    const group=rules.filter(rule=>(rule.action==='rpc')===rpc);
    if (!group.length) continue;
    const ids=group.map(r=>r.id);
    requireValid(ids.every(id=>/^\d+$/.test(id)));
    const rows=await query(rpc?routines:relations,['{'+ids.join(',')+'}']);
    for (const rule of group) {
      const found=rows.filter(r=>r.id===rule.id);
      if (!found.length) continue;
      try {
        objects.push(describe(rule,found));
      } catch(error) {
        // One revoked or incompatible target must not disable independent tools.
        if (target || !['stale','revoked','invalid'].includes(error.message)) throw error;
      }
    }
  }
  requireValid(new Set(objects.map(o=>o.id+o.action)).size===objects.length);
  return objects;
}
