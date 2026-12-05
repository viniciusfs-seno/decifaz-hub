import test from'node:test'
import assert from'node:assert/strict'
import{tourSteps,tourVersion}from'../src/product-tour-content.ts'

test('Tour curto acompanha permissões sem prometer ações financeiras ao Comercial',()=>{
 const commercial=tourSteps({commercialWrite:true,projectsWrite:false,financial:false,admin:false})
 assert.equal(commercial.length,6);assert.equal(new Set(commercial.map(s=>s.id)).size,commercial.length)
 assert.ok(!commercial.some(s=>['financeiro','equipe'].includes(s.id)))
 assert.match(commercial.find(s=>s.id==='operacao').body,/necessário o papel/)
 assert.ok(commercial.every(s=>s.body&&s.path.length&&s.hint&&s.anchor))
 const admin=tourSteps({commercialWrite:true,projectsWrite:true,financial:true,admin:true})
 assert.equal(admin.length,8);assert.equal(admin.at(-1).id,'ajuda');assert.equal(tourVersion,'portal-intro-v1')
 assert.match(admin.find(s=>s.id==='operacao').hint,/áudio desativado/)
 assert.match(admin.find(s=>s.id==='financeiro').hint,/E-mail de avisos permanece desligado/)
})
