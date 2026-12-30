const TZ = 'Europe/Kyiv';

function getKyivDateKey(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    })
      .formatToParts(date)
      .filter(p => p.type !== 'literal')
      .map(p => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function decodeHtml(str) {
  return str
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&ndash;|&mdash;/g, '–');
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');

  try {
    const response = await fetch('https://t.me/s/Svitlo_Kyiv_Region', {
      cache: 'no-store',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    if (!response.ok) {
      return res.status(502).json({ error: 'Не удалось загрузить канал Telegram' });
    }

    const html = await response.text();
    const bubbles = [...html.matchAll(/<div class="tgme_widget_message_bubble"[\s\S]*?(?=<div class="tgme_widget_message_wrap"|$)/g)];
    const todayKey = getKyivDateKey();

    const candidates = [];

    for (let i = bubbles.length - 1; i >= 0; i--) {
      const bubble = bubbles[i][0];
      const textMatch = bubble.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
      if (!textMatch) continue;

      const dtMatch = bubble.match(/<time[^>]*datetime="([^"]+)"/);
      const datetime = dtMatch ? dtMatch[1] : null;
      const postDayKey = datetime ? getKyivDateKey(new Date(datetime)) : null;

      const postIdMatch = bubble.match(/data-post="([^"]+)"/);
      const postId = postIdMatch ? postIdMatch[1] : null;

      const text = decodeHtml(textMatch[1]);
      const lines = text.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);

      for (const line of lines) {
        if (/(?:черга|очередь|група|группа)?\s*4[.,]2\b/i.test(line)) {
          const timeMatches = [...line.matchAll(/(\d{1,2}[:.]\d{2})\s*[–—\-]\s*(\d{1,2}[:.]\d{2})/g)];
          if (timeMatches.length > 0) {
            candidates.push({
              index: i,
              postId,
              datetime,
              isToday: postDayKey === todayKey,
              rawLine: line,
              slots: timeMatches.map(m => ({
                start: m[1].replace('.', ':').padStart(5, '0'),
                end: m[2].replace('.', ':').padStart(5, '0')
              }))
            });
            break;
          }
        }
      }
    }

    // Сначала берём самый свежий пост за сегодня; если за сегодня текста 4.2 нет — последний найденный
    const picked = candidates.find(c => c.isToday) || candidates[0] || null;

    return res.status(200).json({
      queue: '4.2',
      source: 't.me/Svitlo_Kyiv_Region',
      todayKey,
      postId: picked?.postId || null,
      postDate: picked?.datetime || null,
      isToday: Boolean(picked?.isToday),
      slots: picked?.slots || [],
      rawLine: picked?.rawLine || null,
      candidatesCount: candidates.length,
      updatedAt: new Date().toISOString()
    });
  } catch (err) {
    return res.status(500).json({ error: 'Ошибка парсинга: ' + err.message });
  }
}
