// No network and no model generation. Check each queued ID against its actual
// catalogue, package header and available wall survey, in street order.
import fs from 'node:fs'
import assert from 'node:assert/strict'
const id='takuhoku-7-2',base='data/areas/'+id+'/',lib='samples/housing/'
const json=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const resume=json(base+'housing-resume.json'),survey=json(base+'housing-progress.json')
assert.equal(resume.release,json(base+'current.json').release)
const seen=new Set(),problems=[]
let verified=0,partial=0,missing=0,compared=0
for(const [road,rows] of Object.entries(resume.streetQueue)){
  for(const {no,priority} of rows){
    const b=resume.buildings[no]
    try{
      assert(!seen.has(no))
      seen.add(no)
      const info=json(lib+'data/'+no+'.json')
      assert.equal(info.no,no)
      assert.equal(info.id,b.id)
      assert.equal(info.gsiId,b.fid)
      assert(fs.existsSync(lib+no+'.html'))
      assert.equal(b.roofReview?.linked??false,!!info.profile?.aerialRoof)
      const file=lib+'glb/'+no+'.glb',fd=fs.openSync(file,'r')
      try{
        const buf=Buffer.alloc(12)
        fs.readSync(fd,buf,0,12,0)
        assert.equal(buf.toString('ascii',0,4),'glTF')
        assert.equal(buf.readUInt32LE(4),2)
        assert.equal(buf.readUInt32LE(8),fs.fstatSync(fd).size)
      }finally{fs.closeSync(fd)}
      assert.deepEqual(priority.map(v=>v.wall).sort(),[...b.missing].sort())
      const walls=survey.entries[b.id].walls
      for(const w of Object.values(walls))if(w.status==='比較検証済み')compared++
      missing+=b.missing.length
      partial+=Number(b.individual)
      verified+=Number(b.verified)
      assert(!b.verified||!b.missing.length)
    }catch(e){problems.push([road,no,e.message.slice(0,60)])}
  }
}
const total=Object.keys(resume.buildings).length
const report={streets:Object.keys(resume.streetQueue).length,total,queued:seen.size,missing,compared,partial,verified,errors:problems.length}
console.log({...report,examples:problems.slice(0,3)})
assert.equal(seen.size,Object.values(resume.buildings).filter(b=>b.missing.length&&!b.verified).length)
assert.equal(problems.length,0)
if(process.argv.includes('--record')){
  const path=base+'housing-resume.json'
  resume.sourceCheck={date:'2026-12-28',coverage:'streetQueue',source:'survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-roof-review.md',
    note:'地上資料の新規利用根拠なし。既存の調査状態を維持。priorityは候補方位であり可視性は未確定。',
    packageCheck:'scripts/validate/housing-queue.mjs',checkedRelease:resume.release}
  fs.writeFileSync(path,JSON.stringify(resume)+'\n')
}
