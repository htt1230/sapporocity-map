import { presets } from './atmosphere.js'

const settingsKey = 'roadmodule:takuhoku:settings'
const settingsGroups = ['clock', 'weather', 'street', 'sign', 'signals', 'extension', 'curb', 'drains', 'display']

function settingsProfile(data) {
  const settings = Object.fromEntries(settingsGroups.map((group) => [
    group, Object.fromEntries(Object.entries(data[group]).filter(([, value]) =>
      ['number', 'boolean', 'string'].includes(typeof value),
    )),
  ]))
  // The editable distances are settings. Approach and side stay in junction.json.
  settings.drains.distances = data.drains.points.map(([, , distance]) => distance)
  return { version: 1, settings }
}

function applyProfile(data, profile) {
  if (profile?.version !== 1 || !profile.settings) return
  const supported = settingsProfile(data).settings
  for (const group of settingsGroups) {
    for (const [key, current] of Object.entries(supported[group])) {
      const value = profile.settings[group]?.[key]
      if (typeof value !== typeof current || typeof value === 'object') continue
      if (typeof value === 'number' && !Number.isFinite(value)) continue
      if (group === 'weather' && key === 'preset' && !presets[value]) continue
      if (group === 'clock' && key === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) continue
      if (group === 'clock' && key === 'time' && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) continue
      data[group][key] = value
    }
  }
  const distances = profile.settings.drains?.distances
  if (Array.isArray(distances)) data.drains.points.forEach((point, index) => {
    if (Number.isFinite(distances[index])) point[2] = distances[index]
  })
}

export function restoreSettings(data) {
  const defaults = settingsProfile(data)
  try {
    const saved=JSON.parse(localStorage.getItem(settingsKey))
    const d=saved?.settings?.display
    // Adopt the new pavement defaults only for a complete, untouched legacy set.
    if(d?.roughness===1 && d.reflection===.18 && d.wetReflection===.25 && d.wetRoughness===.82){
      for(const k of ['roughness','reflection','wetReflection','wetRoughness'])delete d[k]
    }
    applyProfile(data,saved)
  } catch {
    // Storage can be disabled and previously saved JSON can be malformed.
  }
  return defaults
}

const icons = {
  lamp: 'M5 22V7Q5 3 10 3H14V6 M9 10Q9 6 14 6Q19 6 19 10Z M14 13V17 M10 13L8 16 M18 13L20 16',
  guide: 'M3 3H21V16H3Z M7 16V22 M17 16V22 M12 13V6 M9 9L12 6L15 9',
  signal: 'M8 2H16V22H8Z M11 6H13 M11 12H13 M11 18H13',
  box: 'M12 2 22 7.5V17L12 22 2 17V7.5Z M2 7.5 12 13 22 7.5 M12 13V22',
  walk: 'M15 3.5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0 M5 12l2-4 5-1 4 5h4 M12 7l-2 7 5 3 1 5 M10 14l-2 4-5 3',
  grid: 'M3 3H21V21H3Z M3 9H21M3 15H21M9 3V21M15 3V21',
  settings: 'M3 6h4m4 0h10M3 17h11m4 0h3M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  top: 'M3 3H21V21H3Z M3 12H21 M12 3V21',
  side: 'M2 18H22M4 14H11V9H20V14Z',
  curb: 'M2 16H10V9L12 7H22 M2 20H22M14 7V16H22',
  drain: 'M2 5H22V19H2Z M6 5V19 M10 5V19 M14 5V19 M18 5V19 M2 12H22',
  close: 'M5 5L19 19M19 5L5 19',
  reset: 'M4 10A8 8 0 1 1 5 17 M4 4V10H10',
}
for (const el of document.querySelectorAll('[data-icon]')) {
  el.insertAdjacentHTML(
    'afterbegin',
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
      icons[el.dataset.icon] +
      '"/></svg>',
  )
}

export function panel(data, defaults, updateModel) {
  const $ = (s) => document.querySelector(s)
  const status = $('#settings-status')
  const changed = (group, key) => {
    try {
      localStorage.setItem(settingsKey, JSON.stringify(settingsProfile(data)))
      status.textContent = ''
    } catch {
      status.textContent = '設定をブラウザに保存できませんでした。'
    }
    updateModel(group, key)
  }
  const grid = $('#grid')
  const setGrid = () => grid.setAttribute('aria-pressed', data.display.grid)
  const sync = [
    setGrid,
    () => {
      $('#preset').selectedIndex = data.weather.preset
      $('#date').value = data.clock.date
      $('#time').value = data.clock.time
      const paused = data.clock.paused
      $('#play').textContent = paused ? '▶' : 'Ⅱ'
      $('#play').setAttribute('aria-label', paused ? '時間を進める' : '時間を停止')
    },
  ]
  $('#preset').onchange = (event) => {
    const w = data.weather
    w.preset = event.target.selectedIndex
    const [coverage, density, base, depth, kind] = presets[w.preset]
    Object.assign(w, { coverage, density, base, depth, kind })
    refresh()
    changed('weather')
  }
  for (const key of ['date', 'time']) {
    const field = $('#' + key)
    field.onchange = () => {
      if (field.value && field.validity.valid) {
        Object.assign(data.clock, { [key]: field.value, live: false, paused: true })
        changed('clock', key)
      }
      refresh()
    }
  }
  $('#play').onclick = () => {
    data.clock.live = false
    data.clock.paused = !data.clock.paused
    refresh()
    changed('clock', 'paused')
  }
  const refresh = () => sync.forEach((fn) => fn())
  grid.onclick = () => {
    data.display.grid = !data.display.grid
    refresh()
    changed('display')
  }
  const toggle = () => {
    $('aside').hidden = !$('aside').hidden
    $('#open').setAttribute('aria-expanded', !$('aside').hidden)
  }
  $('#open').onclick = toggle
  $('#close').onclick = toggle
  $('#export-settings').onclick = () => {
    const json = JSON.stringify(settingsProfile(data), null, 2) + '\n'
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'takuhoku-settings.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  $('#reset').onclick = () => {
    applyProfile(data, defaults)
    refresh()
    changed('all')
  }
  const d = data.drains
  const sections = [
    [
      'clock',
      '日時・太陽（日本時間）',
      [
        ['live', 'リアルタイム連動'],
        ['rate', '進行速度', 1, 3600, 1, '倍'],
      ],
    ],
    [
      'weather',
      '雲と風',
      [
        ['kind', '種類', ['積雲', '層雲', '巻雲']],
        ['coverage', '雲量', 0, 1, 0.01],
        ['density', '密度', 0, 2, 0.01],
        ['base', '雲底高度', 100, 6000, 10, 'm'],
        ['depth', '厚さ', 50, 2000, 10, 'm'],
        ['wind', '風向（吹いてくる方位）', 0, 360, 1, '°'],
        ['velocity', '風速', 0, 40, 0.5, 'm/s'],
        ['speed', '移動速度', 0, 20, 0.1, '倍'],
        ['simple', '簡易雲'],
      ],
    ],
    [
      'street',
      '街灯（推定配置）',
      [
        ['operation', '点灯', ['日没連動', '常時点灯', '消灯']],
        ['luminosity', '明るさ', 0, 2, 0.05, '倍'],
      ],
    ],
    [
      'sign',
      '青看板（仮設）',
      [
        ['retro', '再帰反射の割合', 0, 60, 1, '％'],
        ['gloss', '鏡面反射の強さ', 0, 1, 0.01],
        ['surfaceRoughness', '板面の粗さ', 0.05, 1, 0.01],
      ],
    ],
    [
      'signals',
      '信号制御（仮周期）',
      [
        ['mode', '点灯', ['自動', '南北 青', '東西 青', '全赤']],
        ['buttons', '押しボタン（仮配置）'],
        ['green', '青', 5, 90, 1, '秒'],
        ['blink', '歩行者点滅', 1, 15, 1, '秒'],
        ['amber', '黄', 1, 8, 1, '秒'],
        ['clear', '全赤', 1, 10, 1, '秒'],
      ],
    ],
    [
      'extension',
      '道路の仮延伸',
      [['meters', '東・南の延伸距離', 0, 100, 5, 'm']],
    ],
    [
      'curb',
      '歩道・縁石',
      [
        ['walk', '歩道高', 0.06, 0.24, 0.005, 'mm'],
        ['height', '縁石高', 0.05, 0.25, 0.005, 'mm'],
        ['width', '縁石幅', 0.12, 0.3, 0.01, 'mm'],
        ['length', 'ブロック長', 0.35, 1.2, 0.05, 'mm'],
        ['bevel', '面取り', 0.003, 0.03, 0.001, 'mm'],
        ['low', '切り下げ高', 0.005, 0.05, 0.005, 'mm'],
        ['transition', 'すり付け長', 0.5, 2.5, 0.1, 'm'],
        ['chips', '縁石の欠け', 0, 100, 1, '%'],
        ['grass', '車道と縁石の草', 0, 100, 1, '%'],
        ['walkGrass', '歩道と縁石の草', 0, 100, 1, '%'],
        ['poleGrass', '柱の根元の草', 0, 100, 1, '%'],
        ['grassKind', '草の種類', ['混生', 'イネ科（細葉）', '広葉雑草', '枯れ草']],
        ['grassDensity', '株の密度', 20, 200, 5, '%'],
        ['grassHeight', '草の高さ', 30, 200, 5, '%'],
        ['pattern', '配置パターン', 1, 100, 1],
      ],
    ],
    [
      'drains',
      '排水設備（推定位置）',
      [
        [
          'type',
          '種類',
          ['雨水桝・普通目', '雨水桝・細目', '並列スリット型', '横断側溝型', '集水桝型', 'コンクリート蓋', '鋳鉄蓋・長穴3列'],
        ],
        ['finish', '金属の色', ['標準・さび鉄', '茶色・さび', '銀色・めっき']],
        ['width', '幅', 0.25, 0.65, 0.01, 'mm'],
        ['length', '長さ', 0.35, 1.2, 0.01, 'mm'],
        ['thickness', '蓋の厚さ', 0.02, 0.09, 0.005, 'mm'],
        ['slotPitch', '長穴の間隔', 0.025, 0.08, 0.001, 'mm'],
        ['pitch', '格子間隔', 0.025, 0.08, 0.001, 'mm'],
        ['axis', '格子の向き', ['道路と平行', '道路と直角']],
        ['offset', '縁石から', 0.0, 0.5, 0.01, 'mm'],
        ...d.points.map(([i, s], n) => [
          n,
          ['西・北側', '西・南側', '東・北側', '南・東側'][n],
          data.arms[i].start + 0.6,
          data.arms[i].end - 0.6,
          0.01,
          'm',
        ]),
        ['auto', '等間隔で追加（推定）'],
        ['interval', '追加間隔', 1.5, 7, 0.1, 'm'],
      ],
    ],
    [
      'display',
      '舗装材質',
      [
        ['normals', 'Normal Map'],
        ['normal', '法線強度', 0, 1.5, 0.01],
        ['roughness', '粗さ', 0.2, 1, 0.01],
        ['reflection', '乾燥時の環境反射', 0, 1, 0.01],
        ['wetReflection', '雨天時の環境反射', 0, 1, 0.01],
        ['wetRoughness', '雨天時の粗さ', 0.5, 1, 0.01],
        ['scale', 'テクスチャ倍率', 0.5, 2, 0.05],
      ],
    ],
    [
      'display',
      '表示・光源',
      [
        ['buildings', '建物・住宅外観（推定含む）'],
        ['headBob', '歩行時の視点の揺れ'],
        ['headBobAmount', '視点の揺れ幅', 0, 2, 0.05, '倍'],
        ['ao', '接触陰影（SSAO）'],
        ['shadow', '影'],
        ['grid', 'グリッド'],
        ['wire', 'ワイヤーフレーム'],
      ],
    ],
  ]
  for (const [group, title, items] of sections) {
    const details = document.createElement('details')
    details.open = group === 'clock' || title === '舗装材質'
    details.innerHTML = '<summary>' + title + '</summary>'
    if (group === 'clock') details.insertAdjacentHTML('beforeend', '<output id="solar"></output>')
    $('#fields').append(details)
    for (const [key, name, min, max, step, unit = ''] of items) {
      const label = document.createElement('label'),
        value = document.createElement('span')
      const select = Array.isArray(min),
        toggle = min === undefined
      const field = document.createElement(select ? 'select' : 'input')
      field.name = key
      if (select) min.forEach((item, i) => field.add(new Option(item, i)))
      else if (toggle) field.type = 'checkbox'
      else Object.assign(field, { type: 'range', min, max, step })
      const ref = () => (typeof key === 'number' ? [data.drains.points[key], 2] : [data[group], key])
      const read = () => {
        const [obj, k] = ref(),
          v = obj[k]
        if (toggle) field.checked = v
        else field.value = v
        if (!toggle && !select) value.textContent = (unit === 'mm' ? Math.round(v * 1000) : v) + ' ' + unit
        if (key === 'slotPitch') label.hidden = data.drains.type !== 6
        if (key === 'pitch') label.hidden = data.drains.type === 6
        if (key === 'finish') label.hidden = data.drains.type === 5
        if (key === 'rate') field.disabled = data.clock.live
        if (key === 'interval') field.disabled = !data.drains.auto
      }
      sync.push(read)
      field.oninput = () => {
        const [obj, k] = ref()
        obj[k] = toggle ? field.checked : +field.value
        if (key === 'live') data.clock.paused = !field.checked
        refresh()
        changed(group, key)
      }
      label.append(name, value, field)
      details.append(label)
    }
  }
  refresh()
}
