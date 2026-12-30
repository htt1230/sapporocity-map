import {auditStreetContacts} from './plateau-audit.mjs'
import fs from 'node:fs'
import {inspectWorld} from '../../src/generators/inspect-world.js'
import {empty} from '../../src/area.js'

globalThis.fetch=async url=>new Response(fs.readFileSync(new URL(url)))
globalThis.localStorage={getItem:()=>null}
const {world,ground}=await inspectWorld(empty())
const {total,errors,existing}=auditStreetContacts(world,ground)
const out={total,errors,existing}
fs.mkdirSync('survey/derived/plateau-final',{recursive:true})
fs.writeFileSync('survey/derived/plateau-final/intrusions.json',JSON.stringify(out))
console.log({total,introduced:errors.length,existing:existing.length,examples:[...errors,...existing].slice(0,4)})
if(errors.length||existing.length)process.exitCode=1
