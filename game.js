let g = null,
  timer
const keys = ['A', 'L', 'S', 'K', 'D', 'J', 'F', 'H', 'Q', 'P', 'W', 'O']
function setup(id) {
  modal(
    'Создать игру',
    `<form onsubmit="event.preventDefault();start()">
 <label>Режим<select id="mode" onchange="modeChange()"><option value="net">Лобби по сети · 2–12 игроков</option><option value="two">На одном экране · 2–12 игроков</option><option value="solo">Один игрок</option></select></label>
 <label>Пакет вопросов<select id="pack"><optgroup label="Мои пакеты">${packs.map((p, i) => '<option value="' + i + '" ' + (i === id ? 'selected' : '') + '>' + esc(p.title) + ' · ' + count(p) + '</option>').join('')}</optgroup><optgroup label="Из архива · загрузка по сети"><option value="random">Случайные темы · 30 вопросов</option>${catalog.map(([key, title], i) => '<option value="ext' + i + '">' + packLabel(i) + ' · ' + catalog[i][2] + '</option>').join('')}</optgroup></select></label>
 <label>Ваше имя<input maxlength="18" id="first" value="${esc(prefs.name === 'Игрок' ? 'Игрок 1' : prefs.name)}"></label>
 <div id="shared"><label>Игроков за экраном<select onchange="localNames()" id="amount">${keys
   .slice(1)
   .map((_, i) => '<option>' + (i + 2) + '</option>')
   .join('')}</select></label><div id="localNames"></div></div>
 <div id="servers"><label>Сервер лобби<select id="route"><option value="-1">Автоматически</option><option value="0">Основной · EMQX</option><option value="1">Запасной · HiveMQ</option></select></label><small>Публичные тестовые серверы. Передавайте ссылку только друзьям. Используйте игровые псевдонимы.</small></div>
 <h3>Автоведущий</h3>${settings()}<button id="create" class="primary">Создать лобби</button></form>`,
  )
  if (packs[id].rows.some((r) => r.qs.some((q) => q.media?.length)))
    $('#mode').value = 'two'
  localNames()
  modeChange()
}
function localNames() {
  const old = [...document.querySelectorAll('#localNames input')].map(
    (e) => e.value,
  )
  $('#localNames').innerHTML = keys
    .slice(1, +$('#amount').value)
    .map(
      (key, i) =>
        '<label>Игрок ' +
        (i + 2) +
        ' · ' +
        key +
        '<input maxlength="18" value="' +
        esc(old[i] ?? 'Игрок ' + (i + 2)) +
        '"></label>',
    )
    .join('')
}
function modeChange() {
  const m = $('#mode').value
  $('#shared').hidden = m !== 'two'
  $('#servers').hidden = m !== 'net'
  $('#create').textContent = m === 'net' ? 'Создать лобби' : 'Начать игру'
}
function quick() {
  const rows = packs.slice(0, 6).flatMap((p) => p.rows)
  const mixed = shuffle(rows).slice(0, 6)
  const id = useMix(mixed)
  begin(id, [prefs.name === 'Игрок' ? 'Игрок 1' : prefs.name, 'Игрок 2'])
}
async function start() {
  const select = $('#pack'),
    v = select.value,
    mode = $('#mode').value,
    first = $('#first').value.trim() || 'Игрок 1'
  const submit = $('#create')
  submit.disabled = true
  try {
    let id = +v
    if (isNaN(id)) {
      submit.textContent = 'Загружаем вопросы…'
      id = await loadChoice(v)
    }
    if (!dlg.open || select !== $('#pack')) return
    if (mode === 'net') {
      if (packs[id].rows.some((r) => r.qs.some((q) => q.media?.length)))
        return showToast('Пакеты с медиа доступны только за одним экраном.')
      connect('', id, first, +$('#route').value)
    } else
      begin(
        id,
        mode === 'solo'
          ? [first]
          : [
              first,
              ...Array.from(
                document.querySelectorAll('#localNames input'),
                (e, i) => e.value.trim() || 'Игрок ' + (i + 2),
              ),
            ],
      )
  } catch {
    showToast(
      'Не удалось загрузить пакет. Выберите встроенный или повторите попытку.',
    )
  } finally {
    if ($('#create') === submit) {
      submit.disabled = false
      modeChange()
    }
  }
}
function advanceTurn() {
  do {
    g.turn = (g.turn + 1) % g.names.length
  } while (g.offline.includes(g.turn))
}
function eligible() {
  return g.names.some((_, i) => !g.offline.includes(i) && !g.miss.includes(i))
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
    offline: [],
    rev: 0,
    until: 0,
  }
  sync()
}
function sync() {
  g.rev++
  broadcast()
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
    if (!net.ready) return showToast('Восстанавливаем соединение…')
    send({ type, val, rev: g.rev })
    return
  }
  let who = player ?? (net ? 0 : g.turn)
  if (type === 'pick' && g.phase === 'board' && who === g.turn) {
    if (!/^\d+:\d+$/.test(val) || g.used.includes(val)) return
    if (typeof val !== 'string') return
    let [r, c] = val.split(':').map(Number)
    if (val !== r + ':' + c) return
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
      if (!eligible()) reveal()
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
  if (g.winner === null) advanceTurn()
}
function say(t) {
  window.speechSynthesis?.cancel()
  if (!prefs.voice || !t || !window.speechSynthesis) return
  const msg = new SpeechSynthesisUtterance(t)
  msg.lang = 'ru-RU'
  speechSynthesis.speak(msg)
}
function draw() {
  const previousInput = document.querySelector('#response')?.value
  if (!document.body.classList.contains('playing')) dlg.close()
  document.body.className = 'playing'
  clearInterval(timer)
  const local = !net,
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
          (net && i === mine
            ? ' (вы)'
            : g.offline.includes(i)
              ? ' · вышел'
              : '') +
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
    let best = Math.max(...scores.filter((_, i) => !g.offline.includes(i)))
    let winners = names.filter(
      (_, i) => scores[i] === best && !g.offline.includes(i),
    )
    let title =
      names.length === 1
        ? 'Игра завершена'
        : winners.length > 1
          ? 'Ничья · ' + winners.join(', ')
          : 'Победитель — ' + winners[0]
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
      speak = g.miss.length ? 'Кто ещё знает ответ?' : g.q
      content +=
        '<p>Кто знает ответ?</p><div class="tools">' +
        names
          .map((n, i) =>
            me(i) && !g.miss.includes(i)
              ? btn(
                  "act('buzz',null," + i + ')',
                  esc(n) + ' · ' + (local ? keys[i] : 'Пробел'),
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
        (guest
          ? '<p>Ждём организатора…</p>'
          : btn("act('next')", 'Дальше →', 'primary'))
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
    '<div id="connection"></div>' +
    scoresHtml +
    content +
    '</div>'
  connectionStatus()
  window.scrollTo(0, 0)
  if (previousInput && $('#response')) $('#response').value = previousInput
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
    (guest
      ? '<p>Остальные игроки продолжат партию.</p>'
      : '<p>Текущая партия завершится для всех.</p>') +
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
  if (net && e.code === 'Space') {
    e.preventDefault()
    act('buzz')
  } else if (!net && keys.includes(e.code.replace('Key', ''))) {
    e.preventDefault()
    act('buzz', null, keys.indexOf(e.code.slice(3)))
  }
})
