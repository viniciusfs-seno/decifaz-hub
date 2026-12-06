import test from 'node:test'
import assert from 'node:assert/strict'
import {inline,parseMarkdown} from '../src/markdown.ts'

test('Negrito, itálico e código viram marcação; o resto fica texto literal',()=>{
 assert.deepEqual(inline('**Dores:** atendimento *lento* e `fila`'),[{text:'Dores:',bold:true},{text:' atendimento '},{text:'lento',italic:true},{text:' e '},{text:'fila',code:true}])
 assert.deepEqual(inline('<img src=x onerror=alert(1)>'),[{text:'<img src=x onerror=alert(1)>'}])
 assert.deepEqual(inline('nome_de_arquivo e 2 * 3 * 4'),[{text:'nome_de_arquivo e 2 * 3 * 4'}])
})

test('Blocos: título, parágrafos com quebra, listas e linhas em branco',()=>{
 const blocks=parseMarkdown('## Contexto\nLinha 1\nLinha 2\n\n- um\n- **dois**\n1. primeiro\n2) segundo\n\n\nFim')
 assert.deepEqual(blocks.map(b=>b.type),['h','p','ul','ol','p'])
 assert.equal(blocks[1].lines.length,2)
 assert.deepEqual(blocks[2].items[1],[{text:'dois',bold:true}])
 assert.deepEqual(parseMarkdown('  \n\n'),[])
})
