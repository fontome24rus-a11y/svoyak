// The organizer keeps the authoritative game state. No answers travel before reveal.
const endpoints = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
]
const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('')
let net = null,
  guest = false,
  mine = 0
const normalizeCode = (s) => s.toLowerCase().replace(/[-\s]/g, '')
function join(code = '') {
  modal(
    'Войти в лобби',
    `<form onsubmit="event.preventDefault();enterRoom()"><label>Код комнаты<input id="code" required maxlength="28" value="${esc(code)}" placeholder="Например, 1-abcd-1234-5678-90ef" autocapitalize="off"></label><label>Ваше имя<input id="nickname" maxlength="18" required value="${esc(prefs.name === 'Игрок' ? 'Гость' : prefs.name)}"></label><button class="primary">Подключиться</button></form>`,
  )
}
function enterRoom() {
  const code = normalizeCode($('#code').value)
  if (!/^[12][0-9a-f]{16}$/.test(code))
    return showToast('Проверьте код или откройте ссылку от организатора.')
  connect(code, 0, $('#nickname').value.trim() || 'Гость')
}
function disconnect() {
  let x = net
  if (!x) return
  net = null
  mine = 0
  guest = false
  clearInterval(x.pulse)
  clearTimeout(x.wait)
  if (x.client?.connected) {
    send({ type: x.host ? 'close' : 'leave' }, x).finally(() =>
      x.client.end(false),
    )
  } else x.client?.end(true)
}
function failure(message) {
  exitGame()
  showToast(message)
}
const encode = (s) => new TextEncoder().encode(s)
async function send(msg, x = net) {
  if (!x?.client?.connected || !x.ready) return
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const body = encode(JSON.stringify({ ...msg, from: x.uid, at: Date.now() }))
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    x.key,
    body,
  )
  const bytes = new Uint8Array(encrypted.byteLength + 12)
  bytes.set(iv)
  bytes.set(new Uint8Array(encrypted), 12)
  if (x.client.connected)
    x.client.publish(x.path + (x.host ? 'out' : 'in'), bytes, {
      qos: 1,
      retain: false,
    })
}
async function connect(code, id, name, route = 0) {
  disconnect()
  guest = !!code
  const token = code || String(Math.max(route, 0) + 1) + randomId()
  const x = (net = {
    host: !guest,
    token,
    id,
    name,
    uid: guest ? randomId() : 'host',
    players: [{ uid: 'host', name }],
    seq: 0,
    last: 0,
    seen: Date.now(),
    ready: false,
  })
  modal('Подключение', '<p>Открываем защищённый канал…</p>')
  dlg.onclose = () => {
    if (net === x && !g && !dlg.open) disconnect()
  }
  try {
    const material = new Uint8Array(
      await crypto.subtle.digest('SHA-512', encode('svoyak/v3/' + token)),
    )
    x.path =
      'svoyak3/' +
      Array.from(material.slice(0, 16), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('') +
      '/'
    x.key = await crypto.subtle.importKey(
      'raw',
      material.slice(32),
      'AES-GCM',
      false,
      ['encrypt', 'decrypt'],
    )
    if (net !== x) return
    const m = (x.client = mqtt.connect(endpoints[Number(token[0]) - 1], {
      connectTimeout: 7000,
      reconnectPeriod: 2200,
      resubscribe: false,
      keepalive: 15,
      queueQoSZero: false,
    }))
    if (!guest && route === -1)
      setTimeout(() => {
        if (net === x && !x.joined && dlg.open) connect('', id, name, 1)
      }, 8500)
    x.wait = setTimeout(() => {
      if (net === x && !x.joined)
        failure(
          guest
            ? 'Комната не отвечает. Проверьте код и попросите организатора проверить связь.'
            : 'Сервер недоступен. Выберите другой сервер в настройках лобби.',
        )
    }, 18000)
    m.on('error', () => {})
    m.on('close', () => {
      if (net === x) {
        x.ready = false
        connectionStatus()
      }
    })
    m.on('connect', () => {
      if (x !== net) return
      m.subscribe(x.path + (x.host ? 'in' : 'out'), { qos: 1 }, (err, res) => {
        if (net !== x) return
        if (err || res?.[0]?.qos === 128)
          return failure(
            'Сервер отклонил подключение. Попробуйте другой сервер.',
          )
        x.ready = true
        x.seen = Date.now()
        if (x.host) {
          x.joined = true
          clearTimeout(x.wait)
          if (!g) lobby()
          broadcast()
        } else send({ type: 'hello', name })
        connectionStatus()
      })
    })
    m.on('message', async (topic, raw) => {
      if (net !== x || raw.length > 500000 || raw.length < 29) return
      try {
        const plain = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: raw.slice(0, 12) },
          x.key,
          raw.slice(12),
        )
        if (net === x) receive(JSON.parse(new TextDecoder().decode(plain)), x)
      } catch {}
    })
    x.pulse = setInterval(() => {
      if (net !== x || !x.ready) return
      if (x.host) {
        for (const p of [...x.players.slice(1)])
          if (Date.now() - p.seen > 26000) drop(p)
        send({ type: 'ping', seq: x.seq })
      } else {
        if (Date.now() - x.seen > 32000)
          return failure('Организатор не отвечает. Проверьте соединение.')
        send({ type: 'hello', name, seq: x.last })
      }
    }, 5500)
  } catch {
    if (net === x)
      failure(
        'Не удалось открыть связь. Используйте актуальный браузер и HTTPS.',
      )
  }
}
function connectionStatus() {
  const el = $('#connection')
  if (el) el.textContent = !net || net.ready ? '' : 'Связь потеряна. Переподключение…'
}
function broadcast() {
  if (!net || guest) return
  const x = net
  send({
    type: 'state',
    seq: ++x.seq,
    players: x.players.map(({ uid, name, offline }) => ({
      uid,
      name,
      offline,
    })),
    title: packs[x.id].title,
    state: g || null,
    left: g ? g.until - Date.now() : 0,
  })
}
function receive(d, x) {
  if (!d || typeof d.from !== 'string') return
  if (!x.host) {
    if (d.from !== 'host') return
    x.seen = Date.now()
    if (d.type === 'close') {
      if (g?.phase === 'end') {
        disconnect()
        return
      }
      return failure('Организатор закрыл комнату.')
    }
    if (d.type === 'reject' && d.to === x.uid) return failure(d.reason)
    if (d.type !== 'state' || d.seq <= x.last) return
    const i = d.players.findIndex((p) => p.uid === x.uid)
    if (i < 1) return
    x.joined = true
    clearTimeout(x.wait)
    mine = i
    x.last = d.seq
    x.players = d.players
    x.title = d.title
    if (!d.state) return lobby()
    if (g && g.rev === d.state.rev) {
      connectionStatus()
      return
    }
    g = d.state
    g.until = Date.now() + d.left
    draw()
    return
  }
  if (!/^[a-f0-9]{16}$/.test(d.from)) return
  let i = x.players.findIndex((p) => p.uid === d.from)
  if (d.type === 'hello') {
    if (i < 0) {
      if (g || x.players.length >= 12 || x.blocked?.has(d.from))
        return send({
          type: 'reject',
          to: d.from,
          reason: g
            ? 'Игра уже началась.'
            : x.players.length >= 12
              ? 'В лобби нет мест.'
              : 'Организатор исключил вас из лобби.',
        })
      const base =
        String(d.name || 'Гость')
          .trim()
          .slice(0, 18) || 'Гость'
      let name = base,
        j = 2
      while (x.players.some((p) => p.name === name)) name = base + ' ' + j++
      x.players.push({ uid: d.from, name, seen: Date.now() })
      lobby()
      broadcast()
    } else {
      let p = x.players[i]
      p.seen = Date.now()
      if (p.offline) {
        p.offline = false
        g.offline = g.offline.filter((v) => v !== i)
        sync()
      } else if (d.seq !== x.seq) broadcast()
    }
    return
  }
  if (i < 1) return
  const p = x.players[i]
  if (d.type === 'leave') return drop(p)
  p.seen = Date.now()
  if (
    g &&
    !p.offline &&
    d.rev === g.rev &&
    ['buzz', 'pick', 'answer'].includes(d.type) &&
    (d.val == null || (typeof d.val === 'string' && d.val.length <= 240))
  )
    act(d.type, d.val, i)
}
function drop(p) {
  if (!net || guest || p.offline) return
  const i = net.players.indexOf(p)
  if (i < 1) return
  if (!g) {
    net.players.splice(i, 1)
    lobby()
    broadcast()
    return
  }
  if (g.phase === 'end') {
    p.offline = true
    return
  }
  p.offline = true
  g.offline.push(i)
  if (g.turn === i) advanceTurn()
  if (g.phase === 'answer' && g.active === i) {
    g.note = p.name + ' вышел из игры'
    g.phase = 'buzz'
    limit()
  }
  if (g.phase === 'buzz' && !eligible()) reveal()
  sync()
}
function kick(i) {
  const p = net.players[i]
  net.blocked ??= new Set()
  net.blocked.add(p.uid)
  send({
    type: 'reject',
    to: p.uid,
    reason: 'Организатор исключил вас из лобби.',
  })
  drop(p)
}
function lobby() {
  const x = net
  const code = x.token[0] + '-' + x.token.slice(1).match(/.{4}/g).join('-')
  const invite = location.href.split('#')[0] + '#join=' + code
  modal(
    'Лобби · ' + x.players.length + ' из 12',
    `<div id="connection"></div><p>${esc(guest ? x.title : packs[x.id].title)}</p>
 <div class="invite"><small>Код комнаты</small><strong id="roomCode">${code}</strong>
 ${btn('copyInvite(false)', 'Код') + btn('copyInvite(true)', icon('Link') + 'Скопировать ссылку')}</div>
 <input id="invite" readonly hidden value="${esc(invite)}">
 <ol class="people">${x.players.map((p, i) => '<li>' + esc(p.name) + (i === mine ? ' · вы' : '') + (!i ? ' · организатор' : !guest ? btn('kick(' + i + ')', icon('X'), '', 'Исключить') : '') + '</li>').join('')}</ol>
 ${guest ? '<p>Ждём старта от организатора…</p>' : '<button id="launch" class="primary" onclick="launchRoom()" ' + (x.players.length < 2 ? 'disabled' : '') + '>Начать игру</button>' + (x.players.length < 2 ? '<p>Пригласите хотя бы одного игрока.</p>' : '')}`,
  )
  connectionStatus()
}
async function copyInvite(link) {
  let t = link ? $('#invite').value : $('#roomCode').textContent
  try {
    await navigator.clipboard.writeText(t)
    showToast(link ? 'Ссылка скопирована' : 'Код скопирован')
  } catch {
    $('#invite').hidden = false
    $('#invite').select()
  }
}
function launchRoom() {
  if (!net?.ready) return showToast('Подождите восстановления связи.')
  if (!guest && net.players.length >= 2 && !g)
    begin(
      net.id,
      net.players.map((p) => p.name),
    )
}
if (/^#join=/.test(location.hash)) {
  join(location.hash.slice(6))
  history.replaceState(null, '', location.href.split('#')[0])
}

