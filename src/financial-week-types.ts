import {money,moneyTotals} from './domain'
export type FinancialItem={currency?:string;kind:string;key:string;origin:string;title:string;owner:string;owner_id:string|null;category:string;contract_id:string|null;project_id:string|null;due_on:string;expected:number;outstanding:number;paid_on:string|null;actual:number;status:string}
export type FinancialReport={week_start:string;week_end:string;as_of:string;generated_at:string;count:number;offset:number;totals:Record<string,number>;totals_ars?:Record<string,number>;items:FinancialItem[]}
export type FinancialClosure={id:string;week_start:string;revision:number;notes:string;report:Omit<FinancialReport,'items'>;actor_id:string;closed_at:string;source_count:number;preserved_count:number;details_complete:boolean}
export const financialLabels:Record<string,string>={forecast:'Receita prevista',received:'Recebido na semana',expenses:'Despesas previstas',paid:'Pago na semana',overdue:'A pagar vencido na posição',overdue_income:'A receber vencido na posição',next_seven:'A pagar em até 7 dias',next_thirty:'A pagar em até 30 dias'}
// Income totals come in BRL (totals) and ARS (totals_ars), shown side by side. Bills and expenses are BRL.
// Closures saved before currencies existed have no totals_ars.
export const financialTotal=(report:Pick<FinancialReport,'totals'|'totals_ars'>,key:string)=>key in (report.totals_ars??{})?moneyTotals({BRL:Number(report.totals[key]),ARS:Number(report.totals_ars![key])}):money(Number(report.totals[key]))
