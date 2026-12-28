// Sanity uses an optional booking deadline in Lisbon time.
const promotionSelection = (() => {
  const format = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Lisbon',year:'numeric',month:'2-digit',day:'2-digit'})
  const day = (now = new Date()) => format.format(now)
  function select(rows, language, now = new Date()) {
    const today = day(now)
    const eligible = rows.filter(r =>
      r && r.status === 'active' && !r._id?.startsWith('drafts.') &&
      r.language === language && r.title?.trim() && r.slug?.trim() &&
      r.heroImage?.trim() && Number.isFinite(r.price) && r.price > 0 &&
      (!r.validUntil || (/^\d{4}-\d{2}-\d{2}$/.test(r.validUntil) &&
      Number.isFinite(Date.parse(r.validUntil)) &&
      new Date(r.validUntil).toISOString().slice(0,10) === r.validUntil &&
      r.validUntil >= today)) && Date.parse(r._createdAt) <= now.getTime()
    ).sort((a,b) => Date.parse(b._createdAt)-Date.parse(a._createdAt) || a.slug.localeCompare(b.slug))
    const seen = new Set()
    return eligible.filter(r => {
      if(seen.has(r.slug)) return false
      seen.add(r.slug)
      return true
    })
  }
  // Day boundaries can be 23 or 25 hours apart in Lisbon.
  function rollover(now=new Date()) {
    const start=now.getTime(), today=day(now)
    let low=start,high=start+26*3600000
    while(high-low>1){
      const mid=Math.floor((high+low)/2)
      if(day(mid)===today)low=mid
      else high=mid
    }
    return high-start
  }
  return {day,select,rollover}
})()
if(typeof module!=='undefined')module.exports=promotionSelection
