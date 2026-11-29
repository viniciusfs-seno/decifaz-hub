type Result<T>={data:T|null;error:unknown}
/** Retry only missing additive columns, in the same authorized view/table.
 * Permission/network errors remain errors; never fall back to raw financial JSON. */
export async function readCompatible<T>(current:()=>Promise<Result<T>>,previous:()=>Promise<Result<T>>):Promise<Result<T>>{
 const result=await current(),error=result.error
 return error&&typeof error==='object'&&'code'in error&&['42703','PGRST204'].includes(String(error.code))?previous():result
}
