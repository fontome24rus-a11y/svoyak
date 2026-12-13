let g,
  peer,
  conn,
  guest = false,
  room = '',
  timer
function setup(id) {
  modal(
    'Создать игру',
    `<form onsubmit="event.preventDefault();start()">
 <label>Пакет вопросов<select id="pack">${packs.map((p, i) => '<option value="' + i + '" ' + (i === id ? 'selected' : '') + '>' + esc(p.title) + ' · ' + count(p) + '</option>').join('')}</select></label>
 <label>Режим<select id="mode" onchange="$('#second').hidden=this.value!=='two'"><option value="two">Вдвоём за одним экраном</option><option value="net">Вдвоём по коду</option><option value="solo">Один игрок</option></select></label>
 <label>Игрок 1 · A<input maxlength="18" id="first" value="${esc(prefs.name === 'Игрок' ? 'Игрок 1' : prefs.name)}"></label><label id="second">Игрок 2 · L<input maxlength="18" id="other" value="Игрок 2"></label>
 <h3>Автоведущий</h3>${settings()}<button class="primary">Начать игру</button></form>`,
  )
}
function quick() {
  begin(Math.floor(Math.random() * 6), [
    prefs.name === 'Игрок' ? 'Игрок 1' : prefs.name,
    'Игрок 2',
  ])
}
function start() {
  let id = +$('#pack').value,
    mode = $('#mode').value,
    n = $('#first').value.trim() || 'Игрок 1'
  if (mode === 'net') {
    if (packs[id].rows.some((r) => r.qs.some((q) => q.media?.length)))
      return showToast('Пакеты с медиа доступны только за одним экраном.')
    connect('', id, n)
  } else
    begin(
      id,
      mode === 'solo' ? [n] : [n, $('#other').value.trim() || 'Игрок 2'],
    )
}
function join() {
  modal(
    'Войти по коду',
    `<form onsubmit="event.preventDefault();connect($('#code').value.trim(),0,$('#nickname').value.trim()||'Игрок 2')"><label>Код комнаты<input id="code" required pattern="[0-9]{6}" maxlength="6" placeholder="6 цифр" inputmode="numeric"></label><label>Ваше имя<input id="nickname" maxlength="18" value="${esc(prefs.name === 'Игрок' ? 'Игрок 2' : prefs.name)}"></label><button class="primary">Подключиться</button></form>`,
  )
}
function disconnect() {
  let p = peer
  peer = conn = null
  guest = false
  room = ''
  p?.destroy()
}
function connect(code, id, n) {
  disconnect()
  guest = !!code
  room =
    code ||
    String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000))
  modal('Игра по коду', '<p id="online">Устанавливаю соединение…</p>')
  const p = (peer = guest ? new Peer() : new Peer('svoyak-ru-' + room))
  function fail() {
    if (peer !== p) return
    exitGame()
    showToast(
      'Связь прервана. Проверьте код и сеть или сыграйте на одном экране.',
    )
  }
  let timeout = setTimeout(() => {
    if (!g && (guest || !p.open)) fail()
  }, 18000)
  dlg.onclose = () => {
    if (!g && peer === p) disconnect()
  }
  function bind(c) {
    if (conn) {
      c.close()
      return
    }
    conn = c
    c.on('close', fail)
    c.on('error', fail)
    c.on('open', () => {
      if (guest) c.send({ name: n })
    })
    c.on('data', (d) => {
      if (peer !== p || !d || conn !== c) return
      if (guest) {
        if (!d.state) return
        clearTimeout(timeout)
        g = d.state
        g.until = Date.now() + d.left
        draw()
      } else if (!g && typeof d.name === 'string') {
        begin(id, [n, d.name.slice(0, 18)])
      } else if (
        g &&
        d.rev === g.rev &&
        ['pick', 'buzz', 'answer', 'next'].includes(d.type)
      )
        act(d.type, d.val, 1)
    })
  }
  p.on('error', fail)
  p.on('open', () => {
    if (p !== peer) return
    if (guest) bind(p.connect('svoyak-ru-' + code, { reliable: true }))
    else
      $('#online').innerHTML =
        'Передайте код второму игроку<h1>' + room + '</h1>Ждём подключения…'
  })
  if (!guest) p.on('connection', bind)
}
function begin(id, names) {
  let p = packs[id]
  g = {
    id,
    title: p.title,
    rows: p.rows.map((r) => ({ name: r.name, values: r.qs.map((q) => q.v) })),
    names,
    scores: names.map(() => 0),
    turn: 0,
    phase: 'board',
    used: [],
    rev: 0,
    until: 0,
  }
  sync()
}
function sync() {
  g.rev++
  if (conn?.open) conn.send({ state: g, left: g.until - Date.now() })
  draw()
}
function current() {
  return packs[g.id].rows[g.r].qs[g.c]
}
function limit(sec = prefs.time) {
  g.until = Date.now() + sec * 1000
}
function norm(s) {
  return String(s)
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}]/gu, '')
}
function act(type, val, player) {
  if (!g) return
  if (
    !guest &&
    type !== 'timeout' &&
    ['answer', 'buzz'].includes(g.phase) &&
    Date.now() >= g.until
  )
    return act('timeout', null, g.active)
  if (guest) {
    conn?.send({ type, val, rev: g.rev })
    return
  }
  let who = player ?? (conn ? 0 : g.turn)
  if (type === 'pick' && g.phase === 'board' && who === g.turn) {
    if (!/^\d+:\d+$/.test(val) || g.used.includes(val)) return
    let [r, c] = val.split(':').map(Number)
    if (!g.rows[r]?.values[c]) return
    Object.assign(g, { r, c, phase: 'buzz', miss: [], note: '', winner: null })
    let { q, v, media } = current()
    Object.assign(g, { q, v, media })
    g.used.push(val)
    limit()
  } else if (
    type === 'buzz' &&
    g.phase === 'buzz' &&
    !g.miss.includes(who) &&
    g.names[who]
  ) {
    g.active = who
    g.phase = 'answer'
    limit()
  } else if (
    (type === 'answer' || type === 'timeout') &&
    g.phase === 'answer' &&
    g.active === who
  ) {
    let correct =
      type === 'answer' &&
      norm(val) &&
      current().a.some((a) => norm(a) === norm(val))
    g.scores[who] += correct ? g.v : -g.v
    g.note =
      g.names[who] +
      (correct
        ? ' · верно! +'
        : type === 'timeout'
          ? ' · время вышло, −'
          : ' · неверно, −') +
      g.v
    if (correct) {
      g.turn = who
      g.winner = who
      reveal()
    } else {
      g.miss.push(who)
      if (g.miss.length === g.names.length) reveal()
      else {
        g.phase = 'buzz'
        limit()
      }
    }
  } else if (type === 'timeout' && g.phase === 'buzz') {
    g.note = 'Время вышло'
    reveal()
  } else if (type === 'next' && g.phase === 'result') {
    g.phase =
      g.used.length === g.rows.reduce((a, r) => a + r.values.length, 0)
        ? 'end'
        : 'board'
  } else return
  sync()
}
function reveal() {
  g.phase = 'result'
  g.solution = current().a.join(' / ')
  g.until = 0
  if (g.winner === null) g.turn = (g.turn + 1) % g.names.length
}
function say(t) {
  window.speechSynthesis?.cancel()
  if (!prefs.voice || !t || !window.speechSynthesis) return
  const msg = new SpeechSynthesisUtterance(t)
  msg.lang = 'ru-RU'
  speechSynthesis.speak(msg)
}
function draw() {
  if (!document.body.classList.contains('playing')) dlg.close()
  document.body.className = 'playing'
  clearInterval(timer)
  const mine = guest ? 1 : 0,
    local = !conn,
    me = (i) => local || i === mine
  const { phase, names, scores, turn } = g
  let content = '',
    speak = ''
  const scoresHtml =
    '<div class="scores">' +
    names
      .map(
        (n, i) =>
          '<div class="' +
          ((phase === 'answer' ? g.active : turn) === i ? 'turn' : '') +
          '">' +
          esc(n) +
          (conn && i === mine ? ' (вы)' : '') +
          ' <b>' +
          Number(scores[i]) +
          '</b></div>',
      )
      .join('') +
    '</div>'
  if (phase === 'board') {
    content =
      '<h2>Выбирает ' +
      esc(names[turn]) +
      '</h2><div class="board">' +
      g.rows
        .map(
          (r, j) =>
            '<div class="row"><strong>' +
            esc(r.name) +
            '</strong>' +
            r.values
              .map((v, k) => {
                let key = j + ':' + k,
                  used = g.used.includes(key)
                return `<button ${used || !me(turn) ? 'disabled' : ''} onclick="act('pick','${key}')">${used ? '·' : Number(v)}</button>`
              })
              .join('') +
            '</div>',
        )
        .join('') +
      '</div>'
  } else if (phase === 'end') {
    let title =
      scores.length === 1
        ? 'Игра завершена'
        : scores[0] === scores[1]
          ? 'Ничья!'
          : 'Победитель — ' + names[scores[0] > scores[1] ? 0 : 1]
    content =
      '<h1>' + esc(title) + '</h1>' + btn('exitGame()', 'На главную', 'primary')
    if (dlg.open) dlg.close()
    if (!guest) {
      prefs.scores = prefs.scores
        .concat(names.map((n, i) => [n, scores[i]]))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
      save()
    }
    speak = title
  } else {
    content =
      '<p>' +
      esc(g.rows[g.r].name) +
      ' · ' +
      Number(g.v) +
      ' баллов ' +
      (phase === 'result' ? '' : '<strong id="clock"></strong>') +
      '</p><h2>' +
      esc(g.q) +
      '</h2>'
    if (local)
      for (let [tag, url] of g.media || [])
        content +=
          tag === 'image'
            ? '<img src="' + url + '">'
            : '<' + tag + ' controls src="' + url + '"></' + tag + '>'
    if (g.note) content += '<p>' + esc(g.note) + '</p>'
    if (phase === 'buzz') {
      speak = g.miss.length ? 'Отвечает соперник' : g.q
      content +=
        '<p>Кто знает ответ?</p><div class="tools">' +
        names
          .map((n, i) =>
            me(i) && !g.miss.includes(i)
              ? btn(
                  "act('buzz',null," + i + ')',
                  esc(n) + ' · ' + (local ? ['A', 'L'][i] : 'Пробел'),
                  'primary',
                )
              : '',
          )
          .join('') +
        '</div>'
    } else if (phase === 'answer') {
      content += '<p>Отвечает ' + esc(names[g.active]) + '</p>'
      if (me(g.active))
        content += `<form onsubmit="event.preventDefault();act('answer',$('#response').value,${Number(g.active)})"><input id="response" maxlength="240" autocomplete="off" placeholder="Ваш ответ" required><button class="primary">Ответить</button></form>`
    } else {
      speak = 'Правильный ответ. ' + g.solution
      content +=
        '<h3>Правильный ответ</h3><h2>' +
        esc(g.solution) +
        '</h2>' +
        btn("act('next')", 'Дальше →', 'primary')
    }
  }
  main.innerHTML =
    '<div class="panel game"><div class="tools">' +
    btn('leave()', icon('ArrowLeft'), '', 'Выйти') +
    '<b>' +
    esc(g.title) +
    '</b>' +
    btn('voice()', icon(prefs.voice ? 'Volume2' : 'VolumeX'), '', 'Озвучка') +
    '</div>' +
    scoresHtml +
    content +
    '</div>'
  window.scrollTo(0, 0)
  $('#response')?.focus()
  say(speak)
  if ($('#clock')) {
    function tick() {
      let s = Math.ceil((g.until - Date.now()) / 1000)
      $('#clock').textContent = ' · ' + Math.max(s, 0) + ' с'
      if (s <= 0 && !guest) act('timeout', null, g.active)
    }
    timer = setInterval(tick, 200)
    tick()
  }
}
function voice() {
  prefs.voice = !prefs.voice
  save()
  $('.game .tools button:last-child').innerHTML = icon(
    prefs.voice ? 'Volume2' : 'VolumeX',
  )
  say(g.phase === 'buzz' ? g.q : '')
}
function leave() {
  modal(
    'Выйти из игры?',
    '<p>Текущая партия завершится.</p>' +
      btn('exitGame()', 'Выйти', 'primary') +
      btn('dlg.close()', 'Остаться'),
  )
}
function exitGame() {
  dlg.onclose = null
  dlg.close()
  clearInterval(timer)
  say('')
  disconnect()
  g = null
  document.body.className = ''
  go(0)
}
document.addEventListener('keydown', (e) => {
  if (!g || dlg.open || e.repeat || g.phase !== 'buzz') return
  if (conn && e.code === 'Space') {
    e.preventDefault()
    act('buzz')
  } else if (!conn && ['KeyA', 'KeyL'].includes(e.code)) {
    e.preventDefault()
    act('buzz', null, e.code === 'KeyA' ? 0 : 1)
  }
})
