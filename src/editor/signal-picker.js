import { signalCatalog, orientation, stage, category } from '../signal-pack.js';

function node(tag, text, parent) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  parent.append(el);
  return el;
}

export function signalPicker(parent, item, save, preview, uuid) {
  const panel = node('details', '', parent);
  panel.className = 'signal-pack';
  panel.id = 'signal-pack';
  node('summary', '信号機パックから選択', panel);
  const info = node('small', '図鑑を読み込み中…', panel);
  const filters = node('div', '', panel);
  const list = node('select', '', panel);
  list.size = 5;
  list.id = 'pack-model';
  list.setAttribute('aria-label', '信号機の型式');
  const detail = node('small', '', panel);
  const apply = node('button', '選択した灯器を適用', panel);
  apply.id = 'pack-apply';
  apply.type = 'button';
  apply.disabled = true;
  panel.addEventListener('toggle', async () => {
    if (!panel.open || filters.childElementCount) return;
    try {
      const rows = await signalCatalog();
      if (!panel.isConnected) return;
      const checks = [];
      function filter(title, key, read, initial = '') {
        const label = node('label', title, filters);
        const select = node('select', '', label);
        select.id = 'pack-' + key;
        select.add(new Option('すべて', ''));
        for (const value of [...new Set(rows.map(read).filter(Boolean))].sort()) {
          select.add(new Option(value, value));
        }
        select.value = initial;
        checks.push(row => !select.value || read(row) === select.value);
      }
      function search(title, key, read) {
        const label = node('label', title, filters);
        const input = node('input', '', label);
        input.id = 'pack-' + key;
        input.type = 'search';
        checks.push(row => read(row).toLowerCase().includes(input.value.trim().toLowerCase()));
      }
      const ped = item.kind === 'pedestrian';
      filter('用途', 'kind', category, ped ? '歩行者用' : '車両用');
      filter('制作状況', 'stage', stage);
      filter('メーカー', 'maker', r => r.maker);
      filter('取付', 'orientation', orientation);
      filter('光源', 'light', r => r.light);
      search('製品名', 'product', r => [r.product,r.family,r.group].join(' '));
      search('型式', 'code', r => [r.code,r.detailCode,r.type].join(' '));
      search('モデルID', 'id', r => r.id);
      const byId = new Map(rows.map(r => [r.id,r]));
      const count = rows.filter(r => r.available).length;
      function refresh() {
        const subset = rows.filter(row => checks.every(test => test(row)));
        info.textContent = '図鑑 ' + rows.length + ' 件 / 3D ' + count + ' 件 / 該当 ' + subset.length + ' 件';
        list.replaceChildren();
        for (const row of subset) {
          const opt = new Option([stage(row),row.maker,row.product,row.code,row.id].filter(Boolean).join(' · '),row.id);
          opt.disabled = !row.available;
          list.add(opt);
        }
        list.value = item.modelId || '';
        detail.textContent = '制作済みの型式を選ぶとプレビューを表示します。';
        apply.disabled = true;
      }
      filters.oninput = refresh;
      let patch;
      list.onchange = () => {
        const row = byId.get(list.value);
        const arrow = row?.kind === 'arrow';
        apply.disabled = !row?.available || ped !== (row.kind === 'pedestrian');
        if (apply.disabled) {
          detail.textContent = '設備の用途に合う制作済みモデルを選択してください。';
          return;
        }
        if(arrow&&!item.modelId){
          apply.disabled=true
          detail.textContent='先に主灯器を設定してください。'
          return
        }
        if(arrow){
          const old=item.arrowHead
          const direction=row.directions?.[0] || 'straight'
          patch={arrowHead:{
            id:old?.id || uuid(), parentId:item.id, kind:'arrow', modelId:row.id,
            control:old?.control??'off', start:old?.start??0, duration:old?.duration??0,
            direction:old?.modelId===row.id?old.direction:direction
          },arrow:''}
        }else{
          patch={
            modelId:row.id, orientation:row.kind==='horizontal'?'horizontal':'vertical',
            control:item.control||'auto'
          }
          // Observed maker/type and the selected display model are separate fields.
          if(item.status!=='確認済み')Object.assign(patch,{manufacturer:row.maker,designation:row.code})
        }
        detail.textContent = [row.id,stage(row),orientation(row),row.light].join(' · ');
        apply.textContent = arrow ? '主灯器に矢印灯器を追加・変更' : '選択した灯器を適用';
        const candidate={...item,...patch}
        if(arrow)candidate.arrowHead={...patch.arrowHead,control:'on'}
        preview(candidate);
      };
      apply.onclick = () => { if (!apply.disabled) save(patch); };
      refresh();
    } catch (error) {
      info.textContent = '図鑑の読込失敗 ' + error.message;
    }
  });
}
