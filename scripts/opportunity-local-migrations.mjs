import fs from 'node:fs'
import {sql} from '../e2e/helpers/local-db.mjs'
const version=process.argv[2];if(!/^202611290[123]0000$/.test(version??''))throw Error('Somente migrações de oportunidade locais')
const file=fs.readdirSync('supabase/migrations').find(f=>f.startsWith(version));if(!file)throw Error('Migração ausente')
sql(fs.readFileSync('supabase/migrations/'+file,'utf8'));console.log('Migração '+version+' aplicada apenas no contêiner Supabase local, sem reset.')
