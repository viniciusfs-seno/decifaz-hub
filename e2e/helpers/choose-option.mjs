// Exercises the same opening and explicit choice used by the portal.
export async function chooseOption(field,id,query){
 field=field.and(field.page().getByRole('combobox'))
 const listId=await field.getAttribute('aria-controls')
 await field.click()
 if(query!==undefined)await field.fill(query)
 const option=field.page().getByRole('listbox').and(field.page().locator('[id='+JSON.stringify(listId)+']')).locator('[role="option"][data-id='+JSON.stringify(id)+']')
 await option.click()
}
