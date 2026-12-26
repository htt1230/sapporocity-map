// A single release pointer keeps roads, regulation and FGD on the same version.
export async function activeDistrictPath(base) {
  let response
  try {
    response=await fetch(new URL('current.json',base),{cache:'no-store',signal:AbortSignal.timeout(5000)})
  } catch {
    return base
  }
  if(response.status===404) return base
  if(!response.ok) throw Error('District release manifest HTTP '+response.status)
  const {release}=await response.json()
  if(typeof release!=='string'||!/^[0-9a-f]{64}$/.test(release))
    throw Error('Invalid district release manifest')
  return new URL('releases/'+release+'/',base)
}

