import postgres from 'npm:postgres@3.4.7'
import {handle} from './gateway.mjs'

const bindings = JSON.parse(Deno.env.get('ASKBASE_BINDINGS') ?? '[]')
const project = Deno.env.get('SUPABASE_URL')
Deno.serve(request => handle(request, bindings.filter((b: {project:string}) => b.project === project),
  async (config: {dsn:string}, work: (query: unknown) => Promise<unknown>) => {
    const client = postgres(config.dsn, {ssl:'verify-full', max:1, prepare:false,
      connect_timeout:4, onnotice:()=>{}})
    try {
      return await client.begin(async tx => {
        await tx.unsafe("set local search_path = pg_catalog")
        await tx.unsafe("set local statement_timeout = '3500ms'")
        await tx.unsafe("set local lock_timeout = '1s'")
        return await work((sql:string, args: string[] = [])=>tx.unsafe(sql,args))
      })
    } finally {
      await client.end({timeout:1})
    }
  }))
