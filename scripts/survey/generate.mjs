import fs from 'node:fs'
import {resolveSurvey,mergeReviewed} from '../../src/generators/housing-survey.js'
import {residences} from '../../src/generators/housing.js'

// Run the actual browser generator, with the same reviewed layer. No tile downloads.
const [dir,plan]=process.argv.slice(2)
const read=name=>JSON.parse(fs.readFileSync(dir+'/'+name+'.json','utf8'))
const {ids,approved}=JSON.parse(fs.readFileSync(plan,'utf8'))
const housing=read('housing')
housing.houses=housing.houses.filter(h=>ids.includes(h.id))
const survey=mergeReviewed(read('housing-survey'),approved)
const fgd=read('releases/'+read('current').release+'/fgd')
const {entries,models,issues,sites}=resolveSurvey(fgd,housing,survey,read('residential-sites'))
if(issues.length||housing.houses.length!==ids.length)throw Error('Housing ID or edge mismatch')
const result=residences(fgd,housing.houses,models,sites)
for(const child of result.children){
  const arrays=[...Object.values(child.geometry.attributes),child.instanceMatrix,child.instanceColor]
  if(arrays.some(a=>a&&!a.array.every(Number.isFinite)))throw Error('Non-finite geometry')
}
for(const {id,shape,height} of result.userData.bases){
  const row=entries[id]
  row.shape=shape
  row.height=height
  const record=survey.buildings[id]
  row.complete=!!record?.comparison?.complete && Object.values(record.walls).every(w=>w.comparison&&survey.views[w.source])
  row.detailed=!!models[id]
  row.count=result.userData.openings.filter(o=>o.id===id).length
}
process.stdout.write(JSON.stringify(entries))
