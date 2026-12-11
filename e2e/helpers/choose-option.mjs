// Exercises the same opening and explicit choice used by the portal.
export async function chooseOption(field,id){
 const listId=await field.getAttribute('aria-controls')
 await field.click()
 const option=field.page().getByRole('listbox').and(field.page().locator('[id='+JSON.stringify(listId)+']')).locator('[role="option"][data-id='+JSON.stringify(id)+']')
 await option.click()
}
