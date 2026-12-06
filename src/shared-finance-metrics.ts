import {addTo,type Currency,type CurrencyTotals} from './domain.ts'
export type Charge={proposal_id:string;kind:string;period:string;amount:number}
export type Forecast=Charge&{due_on:string}
export type Receipt=Charge&{id:string;received_on:string;reversed_at:string|null;reversal_reason:string|null}
export type Expense={id:string;title:string;due_on:string;amount:number;paid_on:string|null;paid_amount:number|null}
export const chargeKey=(item:Charge)=>[item.proposal_id,item.kind,item.period].join('/')
export const cents=(value:number)=>Math.round(value*100)

export function financeScope(forecasts:Forecast[],receipts:Receipt[],expenses:Expense[],month=''){
 const inMonth=(date:string)=>!month||date.slice(0,7)===month
 return {
  forecasts:forecasts.filter(item=>inMonth(item.due_on)),
  receipts:receipts.filter(item=>inMonth(item.received_on)),
  expenses:expenses.filter(item=>inMonth(item.due_on)),
  payments:expenses.filter(item=>item.paid_on&&inMonth(item.paid_on)),
 }
}

// Revenue totals are kept per currency (the currency of the proposal behind each charge). Expenses are BRL.
export function financeMetrics(forecasts:Forecast[],receipts:Receipt[],expenses:Expense[],today:string,month='',currencyFor:(proposalId:string)=>Currency=()=>'BRL'){
 const scope=financeScope(forecasts,receipts,expenses,month)
 const active=receipts.filter(item=>!item.reversed_at)
 const paid=new Map<string,number>()
 for(const item of active)paid.set(chargeKey(item),(paid.get(chargeKey(item))??0)+cents(item.amount))
 const outstanding=(item:Forecast)=>Math.max(0,cents(item.amount)-(paid.get(chargeKey(item))??0))
 const due=scope.forecasts
 const total=<T extends Charge>(items:T[],value:(item:T)=>number)=>items.reduce<CurrencyTotals>((sum,item)=>addTo(sum,currencyFor(item.proposal_id),value(item)),{BRL:0})
 return {
  outstanding,
  scope,
  forecast:total(due,item=>cents(item.amount)),
  received:total(scope.receipts.filter(item=>!item.reversed_at),item=>cents(item.amount)),
  overdue:total(due.filter(item=>item.due_on<today),outstanding),
  balance:total(due,outstanding),
  expenses:scope.expenses.reduce((sum,item)=>sum+cents(item.amount),0),
  paidExpenses:scope.payments.reduce((sum,item)=>sum+cents(item.paid_amount??0),0),
 }
}
