export default async function* (source) {
  for await (const event of source) {
    yield JSON.stringify({type:event.type, data:event.data})+'\n'
  }
}
