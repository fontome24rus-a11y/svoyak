const $ = (s) => document.querySelector(s),
  main = $('main'),
  dlg = $('dialog')
function esc(v) {
  return String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
function icon(n) {
  return (
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    icons[n]
      .map(
        ([tag, attr]) =>
          '<' +
          tag +
          ' ' +
          Object.entries(attr)
            .map(([k, v]) => k + '="' + v + '"')
            .join(' ') +
          '/>',
      )
      .join('') +
    '</svg>'
  )
}
let prefs = {
  name: 'Игрок',
  voice: true,
  time: 30,
  favs: [],
  scores: [],
  ...JSON.parse(localStorage.svoyak || '{}'),
}
function save() {
  localStorage.svoyak = JSON.stringify(prefs)
}
const btn = (action, body, cls = '', title = '') =>
  `<button class="${cls}" onclick="${action}" title="${title}">${body}</button>`
let page = 0,
  offset = 0,
  news = 0,
  toastTimer,
  track = 0,
  music,
  ctx
function showToast(t) {
  if (dlg.open) {
    let message = dlg.querySelector('.message') || document.createElement('p')
    message.className = 'message'
    message.textContent = t
    dlg.querySelector('h2').after(message)
    return
  }
  $('#toast').textContent = t
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($('#toast').textContent = ''), 4700)
}
const newsText = [
  'Лобби до 12 игроков и 5 234 вопроса из архива уже доступны!',
  'Загрузите свой файл .siq в разделе «Пакеты вопросов».',
  'Играйте за одним экраном с помощью клавиш A и L.',
]
const avatar = '<span class="avatar"></span>'
function shell() {
  $('aside').innerHTML =
    `<button class="logo" onclick="go(0)"><small>Интеллектуальная игра</small><strong>СВОЯК</strong><i>✦</i></button><nav>` +
    ['Главная', 'Играть', 'Пакеты вопросов', 'Профиль', 'Рейтинг', 'Настройки']
      .map((x, i) =>
        btn(
          'go(' + i + ')',
          icon(
            [
              'House',
              'Gamepad2',
              'Files',
              'Users',
              'ChartColumnIncreasing',
              'Settings',
            ][i],
          ) + x,
          page === i ? 'active' : '',
        ),
      )
      .join('') +
    '</nav><div class="radio"></div>'
  radio()
  $('header').innerHTML =
    btn(
      "document.body.classList.toggle('open')",
      icon('Menu'),
      'mobile',
      'Меню',
    ) +
    '<div>' +
    btn('notes()', icon('Bell'), prefs.read ? '' : 'unread', 'Новости') +
    btn('help()', icon('CircleHelp'), '', 'Правила') +
    '</div>' +
    btn(
      'go(3)',
      avatar + '<span>' + esc(prefs.name) + '</span>' + icon('ChevronDown'),
      'profile',
    )
}
function radio() {
  $('.radio').innerHTML =
    '<div class="disc ' +
    (music ? 'spin' : '') +
    '"></div><div>' +
    ['Lo-fi Quiz', 'Тихий дождь', 'После полуночи'][track] +
    '<small>СВОЯК FM</small></div>' +
    btn('play()', icon(music ? 'Pause' : 'Play'), '', 'Музыка') +
    btn('play(true)', icon('SkipForward'), '', 'Следующий трек')
}
function play(next = false) {
  if (next) track = (track + 1) % 3
  if (music) {
    clearInterval(music)
    music = null
    if (!next) return radio()
  }
  ctx ??= new AudioContext()
  ctx.resume()
  let i = 0
  function beat() {
    let n =
      [0, 7, 10, 14, 12, 10, 7, 3][i % 8] +
      [0, -5, 3, -2][Math.floor(i / 8) % 4] +
      track * 2
    for (let note of i % 4 ? [n] : [n, n - 12, n - 24]) {
      let o = ctx.createOscillator(),
        g = ctx.createGain(),
        t = ctx.currentTime
      o.frequency.value = 220 * 2 ** (note / 12)
      o.connect(g).connect(ctx.destination)
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.034, t + 0.04)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6)
      o.start()
      o.stop(t + 1.7)
    }
    i++
  }
  beat()
  music = setInterval(beat, [435, 520, 380][track])
  radio()
}
function modal(title, html) {
  $('#toast').textContent = ''
  dlg.innerHTML =
    btn('dlg.close()', icon('X'), 'close', 'Закрыть') +
    '<h2>' +
    esc(title) +
    '</h2>' +
    html
  dlg.showModal()
}
function notes() {
  prefs.read = true
  save()
  shell()
  modal('Новое на сайте', newsText.map((t) => '<p>' + t + '</p>').join(''))
}
function help() {
  modal(
    'Как играть',
    '<p>Выберите тему и цену на табло. Автоведущий откроет вопрос. Кто первым нажмёт свою кнопку или указанную клавишу (по сети — пробел), тот отвечает.</p><p>Введите ответ и нажмите Enter. За верный ответ вы получаете стоимость вопроса и право выбора. За ошибку или просроченный ответ теряете столько же. Каждый соперник получает одну попытку.</p><p>Регистр, пробелы, знаки препинания и буква ё не влияют на проверку. В конце побеждает игрок с большим счётом.</p>',
  )
}
function card(i) {
  let p = packs[i],
    fav = prefs.favs.includes(i)
  return (
    `<article style="--pos:${(i % 3) * 50}% ${i % 6 < 3 ? 0 : 100}%">` +
    btn(
      'setup(' + i + ')',
      '<b>' +
        esc(p.title) +
        '</b><small>' +
        icon('Files') +
        count(p) +
        ' вопросов</small>',
      'cover',
    ) +
    btn(
      'favorite(' + i + ',this)',
      icon('Star'),
      'star ' + (fav ? 'fav' : ''),
      'В избранное',
    ) +
    '</article>'
  )
}
function favorite(i, b) {
  b.classList.toggle('fav')
  prefs.favs = prefs.favs.filter((x) => x !== i)
  if (b.classList.contains('fav')) prefs.favs.push(i)
  save()
}
function home() {
  main.innerHTML =
    `<section class="welcome"><svg class="cup" viewBox="0 0 24 24" fill="#b779e6"><path fill="#f3b2e8" d="M11 1h2v3h-2zm2 3h2v2h-2zm-3 2h3v2h-3zm7-4h1v2h-1zm0 4h2v2h-2zM5 10h17v2H5zM2 12h4v2H2zm-2 2h2v4H0zm2 4h5v2H2z"/><path d="M5 12h17v6h-2v3h-3v2H9v-2H7v-2H5z"/><path fill="#ffd7da" d="M19 12h2v6h-2zm-2 6h2v2h-2z"/></svg><div><h1>Добро пожаловать в СВОЯК!</h1>Проверь свои знания, сыграй с друзьями и открой <br> новые пакеты вопросов.</div></section>
 <section class="actions">` +
    [
      [
        'Users',
        'Создать игру',
        'Сыграть с друзьями <br>по своим правилам',
        'setup(0)',
      ],
      [
        'Link',
        'Подключиться <br>по коду',
        'Войти в уже созданную <br>игру',
        'join()',
      ],
      ['Shuffle', 'Быстрая игра', '30 вопросов <br>на двоих', 'quick()'],
    ]
      .map(([ic, t, d, a]) =>
        btn(a, icon(ic) + '<b>' + t + '</b><small>' + d + '</small>'),
      )
      .join('') +
    `</section>
 <section class="popular"><div class="heading">${icon('Layers')}Популярные пакеты ${btn('go(2)', 'Смотреть все ' + icon('ArrowRight'))}</div>
 <div class="strip"><div class="cards">${Array.from({ length: 5 }, (_, i) => card((i + offset) % 6)).join('')}</div>${btn('offset=(offset+1)%6;home()', icon('ChevronRight'), 'next', 'Ещё пакеты')}</div>
 <div class="news">${btn('notes()', icon('Megaphone') + 'Новое на сайте')}<span>${newsText[news]}</span><div>${newsText.map((_, i) => btn('news=' + i + ';home()', '', i === news ? 'lit' : '', 'Новость ' + (i + 1))).join('')}</div></div></section>`
}
function go(i) {
  document.body.classList.remove('open')
  if (i === 1) return setup(0)
  page = i
  shell()
  window.scrollTo(0, 0)
  if (!i) return home()
  if (i === 2) return library()
  if (i === 3)
    modal(
      'Профиль',
      `<form onsubmit="event.preventDefault();prefs.name=$('#nick').value.trim()||'Игрок';save();dlg.close();shell()"><label>Имя игрока<input id="nick" required maxlength="18" value="${esc(prefs.name)}"></label><button class="primary">Сохранить</button></form>`,
    )
  if (i === 4)
    modal(
      'Рейтинг',
      '<p>Лучшие результаты на этом устройстве</p>' +
        (prefs.scores
          .map(
            ([n, s], i) => '<p>' + (i + 1) + '. ' + esc(n) + ' · ' + s + '</p>',
          )
          .join('') || 'Завершите первую игру, чтобы попасть в рейтинг.'),
    )
  if (i === 5) modal('Настройки', settings())
  page = main.querySelector('.welcome') ? 0 : 2
  shell()
}
function settings() {
  return `<label class="check"><input type="checkbox" ${prefs.voice ? 'checked' : ''} onchange="prefs.voice=this.checked;save()"> Озвучивать вопросы</label><label>Время на ответ<select onchange="prefs.time=+this.value;save()">${[15, 30, 45, 60].map((n) => '<option value="' + n + '" ' + (n === prefs.time ? 'selected' : '') + '>' + n + ' секунд</option>').join('')}</select></label>`
}
function library(fav = false) {
  main.innerHTML = `<div class="panel"><h2>Пакеты вопросов</h2><div class="tools">${btn('library()', 'Все') + btn('library(true)', icon('Star') + 'Избранное') + btn("$('#file').click()", icon('Upload') + 'Открыть .siq', 'primary')}</div><div class="cards">${packs.map((p, i) => (!fav || prefs.favs.includes(i) ? card(i) : '')).join('') || 'Выберите звезду на обложке.'}</div>
 <h2>Архив сообщества</h2><p>54 пакета · 5 234 вопроса из архива Владимира Хиля. Пакеты загружаются с GitHub.</p>
 <div class="tools">${btn("openArchive('random')", icon('Shuffle') + 'Случайные 30 вопросов', 'primary')}</div>
 <input id="query" type="search" placeholder="Поиск по теме, например «кино»" oninput="showArchive()"><div id="archive"></div>
 <h2>Другие источники</h2>
 <p>Скачайте архив у автора и нажмите «Открыть .siq». Импортированные пакеты доступны до обновления страницы. Сложные сценарии могут быть пропущены.</p>
 <div class="tools">${[
   [
     'FirePacks · Солянка № 4',
     'firepacks.net/pack/3188-solyanka-4-ot-goldensfire',
   ],
   [
     'Steam · GoldensFire',
     'steamcommunity.com/sharedfiles/filedetails/?id=3635881022',
   ],
   ['Ночные посиделки №83', 'firepacks.net/pack/418-nochnye-posidelki-83'],
   ['SIBrowser · Кинопак', 'www.sibrowser.ru/tags/Кинопак'],
 ]
   .map(
     ([t, u]) =>
       '<a target="_blank" rel="noopener" href="https://' +
       u +
       '">' +
       t +
       ' ↗</a>',
   )
   .join('')}</div></div>`
  showArchive()
}
$('#file').onchange = (e) => {
  if (e.target.files[0]) importPack(e.target.files[0])
  e.target.value = ''
}
go(0)
