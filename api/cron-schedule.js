import webpush from 'web-push';

const TZ = 'Europe/Kyiv';
const LEAD_MINUTES = 15;

function getKyivNowParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(date).filter(p => p.type !== 'literal').map(p => [p.type, p.value])
  );
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  const dayKey = `${parts.year}-${parts.month}-${parts.day}`;
  return { dayKey, minutes };
}

function parseSlots(raw) {
  // Ожидает строки вида "10:00-17:00, 22:00-24:00" или массив объектов
  if (Array.isArray(raw)) return raw;
  const text = String(raw || '');
  const matches = [...text.matchAll(/(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})/g)];
  return matches.map(m => ({
    start: Number(m[1]) * 60 + Number(m[2]),
    end: Number(m[3]) * 60 + Number(m[4]),
    label: `${m[1].padStart(2, '0')}:${m[2]}–${m[3].padStart(2, '0')}:${m[4]}`
  }));
}

export default async function handler(req, res) {
  const authHeader = req.headers.authorization || '';
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@domarx.local';

  if (!publicKey || !privateKey) {
    return res.status(500).json({ ok: false, error: 'Missing VAPID keys' });
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);

  // Источник графика: передай SCHEDULE_SLOTS в env (например "10:00-17:00,22:00-24:00")
  // или подтяни с твоего эндпоинта/хранилища расписания.
  const slotsRaw =
    process.env.SCHEDULE_SLOTS ||
    req.query?.slots ||
    '10:00-17:00, 22:00-24:00';
  const slots = parseSlots(slotsRaw);

  const { dayKey, minutes } = getKyivNowParts();
  const alerts = [];

  for (const s of slots) {
    const diffStart = s.start - minutes;
    const diffEnd = s.end - minutes;

    if (diffStart >= 13 && diffStart <= 16) {
      alerts.push({
        id: `${dayKey}-off-${s.label}`,
        type: 'planned_off',
        title: 'Скоро отключение света (очередь 4.2)',
        body: `Плановое отключение через ~15 мин (${s.label}).`
      });
    }
    if (diffEnd >= 13 && diffEnd <= 16) {
      alerts.push({
        id: `${dayKey}-on-${s.label}`,
        type: 'planned_on',
        title: 'Скоро включение света (очередь 4.2)',
        body: `Плановое восстановление через ~15 мин (окно до ${s.label.split('–')[1]}).`
      });
    }
  }

  // Подписки: если хранишь в KV/Upstash/БД — загрузи их сюда.
  // Временный запасной вариант через env PUSH_SUBSCRIPTIONS_JSON (массив JSON-подписок).
  let subscriptions = [];
  try {
    subscriptions = JSON.parse(process.env.PUSH_SUBSCRIPTIONS_JSON || '[]');
  } catch {
    subscriptions = [];
  }

  const sent = [];
  for (const alert of alerts) {
    for (const sub of subscriptions) {
      try {
        await webpush.sendNotification(sub, JSON.stringify(alert));
        sent.push({ id: alert.id, endpoint: sub.endpoint?.slice(-12) });
      } catch (err) {
        sent.push({ id: alert.id, error: err.message });
      }
    }
  }

  return res.status(200).json({
    ok: true,
    tz: TZ,
    dayKey,
    minutes,
    leadMinutes: LEAD_MINUTES,
    alertsFound: alerts.length,
    subscriptionsCount: subscriptions.length,
    sent
  });
}
