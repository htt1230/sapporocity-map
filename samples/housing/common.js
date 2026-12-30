const shapes={
 house:'M3 10 12 3l9 7v11H3z M9 21v-8h6v8',
 map:'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16m6-14v16',
 cube:'m12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5m-9 5v10',
 search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M16 16l5 5',
 arrow:'M5 12h14m-6-6 6 6-6 6',
 reset:'M4 11a8 8 0 1 1 2 7 M4 5v6h6',
 download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 photo:'M3 4h18v16H3zM3 16l6-6 5 5 3-3 4 4M16 8h.1',
 pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 expand:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5'
}
export const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+shapes[k]+'"/></svg>'
export const $=id=>document.getElementById(id)
export const roofs={hip:'寄棟屋根',flat:'陸屋根',gable:'切妻屋根',section:'複合勾配屋根'}
export const finishes={board:'サイディング',render:'塗り壁',brick:'レンガ調',fineBrick:'細目レンガ調'}
export const roof=k=>roofs[k]||'未確認'
export const finish=k=>finishes[k]||'未確認'
export const address=area=>area==='takuhoku-7-2'?'札幌市北区 拓北7条2丁目':area
export const tone=r=>r.review==='要修正'?'要修正':r.status
export const badge=r=>'<span class="badge" data-state="'+tone(r)+'">'+tone(r)+'</span>'
export function header(view=false){
  document.body.insertAdjacentHTML('afterbegin',`<header><div class="bar">
    <a class="brand" href="index.html"><i>${icon('house')}</i>札幌市 3Dマップ</a>
    <span class="divider"></span><a class="section" href="index.html">住宅ライブラリ</a>
    <nav>${view?'<a href="index.html">'+icon('grid')+'一覧へ</a>':''}
    <a href="../../index.html#housing">${icon('map')}全体マップ</a></nav>
  </div></header>`)
}
