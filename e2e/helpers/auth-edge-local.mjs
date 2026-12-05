// Test-only loopback listener. Execute the actual production Edge entrypoint.
const serve=Deno.serve
let server
Deno.serve=handler=>server=serve({hostname:'127.0.0.1',port:0,onListen:({port})=>console.log(JSON.stringify({authEdgeLocalPort:port}))},handler)
await import('../../supabase/functions/hub-auth-invite/index.ts')
await Deno.stdin.readable.pipeTo(new WritableStream())
await server?.shutdown()
