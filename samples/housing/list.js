import {header,$,icon,roof,finish,badge,address,tone} from './common.js'
header()
const form=$('filters')
form.querySelector('.search').insertAdjacentHTML('afterbegin',icon('search'))
const rows=await fetch('catalog.json').then(r=>r.json())
$('place').innerHTML=icon('pin')+[...new Set(rows.map(r=>address(r.area)))].join(' ・ ')
$('counts').innerHTML=[['登録住宅',rows.length],['部分反映',rows.filter(r=>r.status==='部分反映').length],
  ['全体照合済み',rows.filter(r=>r.status==='比較検証済み').length]]
  .map(([label,count])=>'<div><dt>'+label+'</dt><dd>'+count+'<small> 棟</small></dd></div>').join('')
const fields={
  roof:['屋根形状',r=>roof(r.roof)],floors:['階数',r=>r.floors+'階'],
  finish:['外壁材',r=>finish(r.finish)],paint:['外壁色',r=>r.paint||'未確認'],status:['確認状態',tone]
}
const params=new URLSearchParams(location.search)
for(const [key,[title,get]] of Object.entries(fields)){
  const select=form.elements[key]
  select.add(new Option(title,''))
  for(const v of new Set(rows.map(get))){
    const option=new Option(v==='未確認'?title+' 未確認':v,v)
    if(key==='paint'&&v.startsWith('#')){option.text='■  '+v;option.style.color=v}
    select.add(option)
  }
  if(params.has(key))select.value=params.get(key)
}
form.elements.q.value=params.get('q')||''
$('order').value=params.get('order')||'asc'
function draw(){
  const filters=Object.fromEntries(new FormData(form))
  const q=filters.q.trim().normalize('NFKC').toLowerCase()
  const matches=rows.filter(r=>{
    const text=[r.label,r.id,r.gsiId,r.paint,address(r.area),finish(r.finish),roof(r.roof)].join(' ').toLowerCase()
    const digits=q.match(/^(?:家屋)?([0-9]+)$/)
    return (digits?Number(digits[1])===Number(r.no):text.includes(q)||r.gsiGmlId.toLowerCase().includes(q))&&Object.entries(fields).every(([k,[,get]])=>!filters[k]||get(r)===filters[k])
  })
  const sort=$('order').value
  if(sort==='desc')matches.reverse()
  if(sort==='height')matches.sort((a,b)=>b.height-a.height)
  const url=new URLSearchParams()
  for(const [k,v] of Object.entries(filters))if(v)url.set(k,v)
  if(sort!=='asc')url.set('order',sort)
  history.replaceState(null,'',location.pathname+(url.size?'?'+url:''))
  $('result').textContent=matches.length+' / '+rows.length+' 棟'
  $('cards').innerHTML=matches.map(r=>`<a href="${r.no}.html" class="card">
    <div class="thumb"><img loading="lazy" width="480" height="320" src="thumb/${r.no}.png" alt="${r.label}のモデル">${badge(r)}</div>
    <div class="caption"><div><b>${r.label}</b>${icon('arrow')}</div>
      <p>${r.floors}階建て<span></span>${r.height.toFixed(1)} m<span></span>${r.roof?roof(r.roof):'屋根未確認'}</p>
    </div></a>`).join('')||'<p class="empty">該当する住宅がありません。検索条件を変更してください。</p>'
}
form.addEventListener('submit',e=>e.preventDefault())
form.addEventListener('input',draw)
$('order').onchange=draw
form.onreset=()=>{ $('order').value='asc';setTimeout(draw) }
draw()
