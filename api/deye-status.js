import crypto from 'crypto';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');

  const {
    DEYE_API_BASE = 'https://eu1-developer.deyecloud.com',
    DEYE_APP_ID,
    DEYE_APP_SECRET,
    DEYE_EMAIL,
    DEYE_PASSWORD,
    DEYE_STATION_ID = '62521326'
  } = process.env;

  if (!DEYE_APP_ID || !DEYE_APP_SECRET || !DEYE_EMAIL || !DEYE_PASSWORD) {
    return res.status(200).json({ configured: false, error: 'Не заданы переменные DEYE_*' });
  }

  const base = String(DEYE_API_BASE).trim().replace(/\/+$/, '');
  const sha256Pass = crypto.createHash('sha256').update(String(DEYE_PASSWORD).trim()).digest('hex');

  try {
    const tokRes = await fetch(`${base}/v1.0/account/token?appId=${encodeURIComponent(String(DEYE_APP_ID).trim())}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appSecret: String(DEYE_APP_SECRET).trim(),
        email: String(DEYE_EMAIL).trim(),
        password: sha256Pass
      })
    });
    const tokData = await tokRes.json();
    const accessToken = tokData?.accessToken || tokData?.data?.accessToken;

    if (!accessToken) {
      return res.status(502).json({ configured: true, error: 'Нет токена', tokData });
    }

    const headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`
    };

    const stationId = Number(String(DEYE_STATION_ID).trim()) || 62521326;

    const [latestRes, listRes] = await Promise.all([
      fetch(`${base}/v1.0/station/latest`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ stationId })
      }),
      fetch(`${base}/v1.0/station/list`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ page: 1, size: 20 })
      })
    ]);

    const latestData = await latestRes.json();
    const listData = await listRes.json();
    const station =
      (Array.isArray(listData?.stationList)
        ? listData.stationList.find(s => Number(s.id) === stationId) || listData.stationList[0]
        : null) || {};

    const num = (...vals) => {
      for (const v of vals) {
        if (v !== undefined && v !== null && v !== '') {
          const n = Number(v);
          if (!Number.isNaN(n)) return n;
        }
      }
      return 0;
    };

    const soc = num(latestData?.batterySOC, station?.batterySOC);
    const pvPower = num(latestData?.generationPower, station?.generationPower);
    const gridPower = num(latestData?.gridPower, latestData?.wirePower);
    const batPower = num(latestData?.batteryPower);
    const loadPower = num(latestData?.consumptionPower, latestData?.usePower);
    const upsPower = num(latestData?.upsPower, latestData?.outputPower);
    const genPower = num(latestData?.genPower, latestData?.generatorPower);
    const gridVoltage = num(latestData?.gridVoltage);
    const statusStr = String(latestData?.connectionStatus || station?.connectionStatus || '').toUpperCase();
    const gridOnline = statusStr === 'NORMAL' || gridVoltage > 100 || Math.abs(gridPower) > 15;

    return res.status(200).json({
      configured: true,
      stationId,
      stationName: station?.name || 'Дом',
      connectionStatus: statusStr || 'UNKNOWN',
      gridOnline,
      soc,
      gridPower,
      gridVoltage,
      pvPower,
      genPower,
      batPower,
      upsPower,
      loadPower,
      updatedAt: new Date().toISOString()
    });
  } catch (err) {
    return res.status(500).json({ configured: true, error: err.message });
  }
}
