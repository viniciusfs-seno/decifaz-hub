import fs from 'node:fs'
import {authEmail} from '../supabase/functions/_shared/brand-email.mjs'
fs.mkdirSync('supabase/templates',{recursive:true})
for(const kind of ['invite','recovery','email_change','password_changed','magic_link']){
 const {html}=authEmail(kind)
 fs.writeFileSync('supabase/templates/'+kind+'.html',html+'\n')
}
console.log('Cinco templates Auth gerados a partir do layout Decifaz, sem destinatários ou credenciais.')
