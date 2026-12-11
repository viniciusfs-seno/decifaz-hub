type VerificationInput={code?:string;criteria?:string;note?:string;segment:string;city:string;hasContact:boolean}
export function verifyLead(input:VerificationInput):{field:string;message:string}|undefined{
 const checks=(input.criteria??'').split(',').filter(Boolean)
 const complete=['identity','location','contact'].every(key=>checks.includes(key))
 if(input.code==='partial'&&(checks.length<1||checks.length>2))return {field:'verification',message:complete?'Os três critérios estão marcados. Se todos foram conferidos, escolha Conferido e registre a evidência.':'Marque um ou dois critérios conferidos para salvar como Parcial.'}
 if(input.code!=='checked')return
 if(!complete)return {field:'verification',message:'Marque os três critérios conferidos ou escolha Parcial se apenas um ou dois foram confirmados.'}
 if(!input.note?.trim())return {field:'evidence',message:'Registre onde e como os dados foram conferidos.'}
 if(!input.segment)return {field:'segment',message:'Informe o segmento para concluir a verificação.'}
 if(!input.city)return {field:'location',message:'Informe a cidade ou localidade para concluir a verificação.'}
 if(!input.hasContact)return {field:'contact',message:'Informe pelo menos um canal de contato conferido.'}
}

export function leadSaveError(error:unknown):{field?:string;message:string}{
 const e=typeof error==='object'&&error!==null?error as {code?:string;message?:string}:{}
 if(e.code==='42501'||e.code==='PGRST301')return {message:'Sua sessão ou seu papel não permite salvar esta ficha. Confira o espaço e entre novamente se necessário.'}
 if(e.code==='22023'&&e.message==='Confira os critérios e registre a evidência da verificação')return {field:'verification',message:'Revise os critérios e a evidência da verificação cadastral antes de salvar.'}
 if(e.code==='22023')return {message:'O servidor recusou uma combinação de dados. Confira as classificações, a localização e os vínculos selecionados.'}
 if(error instanceof TypeError||!e.code&&/fetch|network/i.test(e.message??''))return {message:'A conexão falhou. Seu rascunho foi mantido. Tente novamente quando estiver online.'}
 return {message:'Não foi possível salvar agora. Seu rascunho foi mantido.'}
}
