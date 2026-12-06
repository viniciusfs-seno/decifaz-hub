// Picks an option of a searchable field (input + datalist) by its id, typing the text the user would see.
export async function chooseOption(field,id){
 const text=await field.evaluate((el,id)=>el.list?.querySelector(`option[data-id="${CSS.escape(id)}"]`)?.value,id)
 if(text===undefined)throw Error('Opção ausente: '+id)
 await field.fill(text)
}
