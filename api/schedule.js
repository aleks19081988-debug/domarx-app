export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=60');

  try {
    const response = await fetch('https://t.me/s/Svitlo_Kyiv_Region', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    if (!response.ok) {
      return res.status(502).json({ error: 'Не удалось загрузить канал Telegram' });
    }

    const html = await response.text();
    const messageBlocks = [...html.matchAll(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/g)];

    let foundSlots = [];
    let matchedPostText = '';
    let postDate = '';

    // Проходим по последним постам с конца (самые свежие внизу)
    for (let i = messageBlocks.length - 1; i >= 0; i--) {
      const rawHtml = messageBlocks[i][1];
      const text = rawHtml
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&ndash;|&mdash;/g, '–')
        .trim();

      // Ищем упоминание очереди 4.2 или 4,2
      const lines = text.split('\n');
      for (const line of lines) {
        if (/(?:черга|очередь|група|группа)?\s*4[.,]2\b/i.test(line)) {
          const timeMatches = [...line.matchAll(/(\d{1,2}[:.]\d{2})\s*[–—\-]\s*(\d{1,2}[:.]\d{2})/g)];
          if (timeMatches.length > 0) {
            foundSlots = timeMatches.map(m => ({
              start: m[1].replace('.', ':').padStart(5, '0'),
              end: m[2].replace('.', ':').padStart(5, '0')
            }));
            matchedPostText = line.trim();
            break;
          }
        }
      }

      if (foundSlots.length > 0) {
        break;
      }
    }

    return res.status(200).json({
      queue: '4.2',
      source: 't.me/Svitlo_Kyiv_Region',
      slots: foundSlots,
      rawLine: matchedPostText || null,
      updatedAt: new Date().toISOString()
    });
  } catch (err) {
    return res.status(500).json({ error: 'Ошибка парсинга: ' + err.message });
  }
}
