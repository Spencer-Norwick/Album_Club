// Serve only the fictional Pages samples on the branch preview.
export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname
    if (!['GET','HEAD'].includes(request.method)) return new Response(null, {status:405})
    if (path.startsWith('/api/')) return new Response(null, {status:404})
    return env.ASSETS.fetch(request)
  }
}
