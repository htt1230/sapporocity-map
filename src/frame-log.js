// Record only frames submitted by the viewer. The next animation timestamp
// closes the previous frame, so a slow step is charged to the correct pose.
const key = 'sapporocity-map:fps:v1'
const limit = 600
const columns = [
  '開始時刻UTC','動作','区間秒','描画フレーム数','FPS','平均フレーム間隔ms','最長フレーム間隔ms',
  'フレーム処理ms','移動処理ms','地面判定回数','地面判定ms','障害物判定回数','障害物判定ms',
  '描画呼出ms','影更新回数','終了X','終了Y','終了Z','視線左右度','視線上下度',
]
const round = value => Math.round(value * 1000) / 1000

function bucket(mode, start) {
  return {mode, start, ms:0, count:0, max:0, cpu:0, move:0, floors:0, floor:0,
    blocks:0, block:0, draw:0, shadows:0}
}

export function frameLog(panel) {
  const output = panel.querySelector('strong')
  const detail = panel.querySelector('span')
  const download = panel.querySelector('button')
  let rows = [], pending = false, saved = 0
  try {
    const old = JSON.parse(localStorage.getItem(key))
    if (Array.isArray(old)) rows = old.slice(-limit).filter(row =>
      Array.isArray(row) && row.length === columns.length && /^\d{4}-[\dT:.Z-]+$/.test(row[0]) &&
      /^[ぁ-んァ-ン一-龥ー]+$/.test(row[1]) && row.slice(2).every(Number.isFinite))
  } catch { /* Storage may be disabled. CSV export still works. */ }

  const frame = {}
  let group, previous, submitted = false, elapsed = 0, renders = 0, ground = 0, samples = 0
  function flush() {
    if (!group?.count) return
    const g = group, n = g.count
    rows.push([new Date(performance.timeOrigin + g.start).toISOString(), g.mode,
      ...[g.ms / 1000, n, 1000*n/g.ms, g.ms/n, g.max, g.cpu/n, g.move/n,
        g.floors/n, g.floor/n, g.blocks/n, g.block/n, g.draw/n, g.shadows,
        g.x, g.y, g.z, g.yaw, g.pitch].map(round)])
    if (rows.length > limit) rows.shift()
    group = null
    pending = true
  }
  function save() {
    if (!pending) return
    saved = performance.now()
    try {
      localStorage.setItem(key, JSON.stringify(rows))
      pending = false
    } catch {
      download.textContent = '一時ログ ↓'
      download.title = 'ブラウザ保存不可。ページを閉じる前にCSVを保存してください'
    }
  }
  function begin(time) {
    if (previous !== undefined && time > previous) {
      const dt = time - previous
      elapsed += dt
      if (submitted) {
        if (group && group.mode !== frame.mode) flush()
        if (samples === 0 || group?.mode !== frame.mode) {
          ground = samples = 0
          detail.textContent = frame.mode + ' · 地面 ' + frame.floor.toFixed(1) + ' ms'
        }
        group ??= bucket(frame.mode, previous)
        group.count++
        group.ms += dt
        group.max = Math.max(group.max, dt)
        group.cpu += frame.cpu
        group.move += frame.move
        group.floors += frame.floors
        group.floor += frame.floor
        group.blocks += frame.blocks
        group.block += frame.block
        group.draw += frame.draw
        group.shadows += frame.shadow
        const camera = frame.camera
        group.x = camera.position.x
        group.y = camera.position.y
        group.z = camera.position.z
        group.yaw = camera.rotation.y * 180 / Math.PI
        group.pitch = camera.rotation.x * 180 / Math.PI
        renders++
        samples++
        ground += frame.floor
        if (group.ms >= 1000) flush()
      } else if (group?.mode === '観察') {
        // Include deliberate skips in observation FPS, but do not write idle rows.
        group.ms += dt
        if (group.ms >= 1000) flush()
      } else if (group) flush()
      if (elapsed >= 500) {
        output.textContent = renders ? (1000 * renders / elapsed).toFixed(1) + ' FPS' : '待機'
        detail.textContent = renders ? frame.mode + ' · 地面 ' + (ground/samples).toFixed(1) + ' ms' : '描画休止中'
        elapsed = renders = ground = samples = 0
        if (time - saved >= 10000) save()
      }
    }
    previous = time
    submitted = false
    frame.start = performance.now()
    frame.floors = frame.floor = frame.blocks = frame.block = frame.move = 0
  }
  function end(mode, camera, drawStart, shadow) {
    const now = performance.now()
    frame.mode = mode
    frame.camera = camera
    frame.cpu = now - frame.start
    frame.draw = now - drawStart
    frame.shadow = Number(shadow)
    submitted = true
  }
  function checkpoint() {
    flush()
    save()
  }
  function pause() {
    checkpoint()
    previous = undefined
    submitted = false
    elapsed = renders = ground = samples = 0
  }
  document.addEventListener('visibilitychange', pause)
  window.addEventListener('pagehide', pause)
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement) checkpoint()
  })
  download.onclick = () => {
    checkpoint()
    const csv = [columns, ...rows].map(row => row.join(',')).join('\r\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['\uFEFF',csv], {type:'text/csv;charset=utf-8'}))
    a.download = 'sapporocity-fps-' + new Date().toISOString().replace(/[:.]/g,'-') + '.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  panel.hidden = false
  return {begin, end, frame, resume(){flush();previous=undefined;submitted=false;elapsed=renders=0}}
}
