function shuffle(items) {
  const copy = items.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}
function packLabel(i) {
  return 'Архив №' + (i + 1) + ' · ' + esc(catalog[i][3][0].toLowerCase())
}
function useMix(rows) {
  const pack = { title: 'Микс · 30 вопросов', rows, mix: true }
  let i = packs.findIndex((p) => p.mix)
  if (i < 0) i = packs.length
  packs[i] = pack
  return i
}
async function loadChoice(value) {
  const random = value === 'random'
  const i = random
    ? Math.floor(Math.random() * catalog.length)
    : Number(value.slice(3))
  const src = catalog[i][0]
  let index = packs.findIndex((p) => p.source === src)
  if (index < 0) index = await importPack(src, true)
  if (!random) return index
  return useMix(
    shuffle(packs[index].rows.filter((r) => r.qs.length >= 5))
      .slice(0, 6)
      .map((r) => ({ name: r.name, qs: r.qs.slice(0, 5) })),
  )
}
async function openArchive(v) {
  const el = $('#archive')
  showToast('Загружаем вопросы…')
  try {
    const i = await loadChoice(v)
    if (el === $('#archive')) setup(i)
  } catch {
    showToast(
      'Архив не отвечает. Попробуйте ещё раз или выберите встроенный пакет.',
    )
  }
}
function showArchive() {
  const query = $('#query').value.toLowerCase().trim()
  $('#archive').innerHTML =
    catalog
      .map(([id, title, n, topics], i) => {
        const sorted = topics.filter((t) => t.toLowerCase().includes(query))
        if (
          !sorted.length &&
          !(title + ' ' + (i + 1)).toLowerCase().includes(query)
        )
          return ''
        return btn(
          "openArchive('ext" + i + "')",
          '<b>№ ' +
            (i + 1) +
            ' · ' +
            n +
            ' вопросов</b><small>' +
            esc(
              (sorted.length ? sorted : topics)
                .slice(0, 4)
                .join(' · ')
                .toLowerCase(),
            ) +
            '</small>',
        )
      })
      .join('') || '<p>Совпадений нет. Попробуйте другое слово.</p>'
}
