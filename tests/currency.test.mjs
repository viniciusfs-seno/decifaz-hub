import test from 'node:test'
import assert from 'node:assert/strict'
import {addTo,currencyOf,money,moneyTotals,suggestedCurrency} from '../src/domain.ts'

const plain=(text)=>text.replace(/\s/g,' ')

test('sugere pesos para estabelecimentos na Argentina e reais nos demais',()=>{
 assert.equal(suggestedCurrency('AR'),'ARS')
 assert.equal(suggestedCurrency('BR'),'BRL')
 assert.equal(suggestedCurrency(undefined),'BRL')
})

test('registros sem moeda ou com moeda desconhecida contam como reais',()=>{
 assert.equal(currencyOf(undefined),'BRL')
 assert.equal(currencyOf('USD'),'BRL')
 assert.equal(currencyOf('ARS'),'ARS')
})

test('formata cada moeda e mostra totais lado a lado, sem somar moedas',()=>{
 assert.equal(plain(money(1500)),'R$ 1.500,00')
 assert.equal(plain(money(1500,'ARS')),'ARS 1.500,00')
 const totals=addTo(addTo({BRL:0},'ARS',200000),'BRL',100)
 assert.deepEqual(totals,{BRL:100,ARS:200000})
 assert.equal(plain(moneyTotals(totals)),'R$ 100,00 · ARS 200.000,00')
 assert.equal(plain(moneyTotals({BRL:0})),'R$ 0,00')
 assert.equal(plain(moneyTotals({ARS:5000},100)),'R$ 0,00 · ARS 50,00')
})
