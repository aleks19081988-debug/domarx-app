export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');

  const {
    DEYE_API_BASE = 'https://eu1-developer.deyecloud.com',
    DEYE_APP_ID,
    DEYE_APP_SECRET,
    DEYE_EMAIL,
    DEYE_PASSWORD,
    DEYE_DEVICE_SN
  } = process.env;

  if (!DEYE_APP_ID || !DEYE_APP_SECRET || !DEYE_DEVICE_SN) {
    return res.status(200).json({
      configured: false,
      message: 'Не заданы переменные DEYE_APP_ID, DEYE_APP_SECRET или DEYE_DEVICE_SN в Vercel'
    });
  }

  try {
    const tokenRes = await fetch(`${DEYE_API_BASE}/v1.0/account/token?appId=${encodeURIComponent(DEYE_APP_ID)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appSecret: DEYE_APP_SECRET,
        email: DEYE_EMAIL,
        password: DEYE_PASSWORD
      })
    });
    const tokenData = await tokenRes.json();
    const accessToken = tokenData?.accessToken || tokenData?.data?.accessToken;

    if (!accessToken) {
      return res.status(502).json({
        configured: true,
        error: 'Не удалось получить токен Deye Cloud',
        details: tokenData?.msg || null
      });
    }

    const devRes = await fetch(`${DEYE_API_BASE}/v1.0/device/latest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify({ deviceSnList: [DEYE_DEVICE_SN] })
    });
    const devData = await devRes.json();
    const device = devData?.deviceDataList?.[0] || devData?.data?.[0] || {};
    const rawMap = Object.fromEntries(
      (Array.isArray(device.dataList) ? device.dataList : []).map(item => [item.key, item.value])
    );

    const num = (...keys) => {
      for (const k of keys) {
        if (rawMap[k] !== undefined && rawMap[k] !== null && rawMap[k] !== '') {
          const v = Number(rawMap[k]);
          if (!Number.isNaN(v)) return v;
        }
      }
      return 0;
    };

    const gridPower = num('GridPower', 'gridPower', 'TotalGridPower');
    const gridVoltage = num('GridVoltage', 'gridVoltage', 'UAC', 'GridVoltageL1');
    const pvPower = num('PVPower', 'pvPower', 'TotalPVPower', 'DCPower');
    const genPower = num('GenPower', 'genPower', 'GeneratorPower');
    const batPower = num('BatteryPower', 'batteryPower', 'BatPower');
    const upsPower = num('UPSPower', 'upsPower', 'BackupPower', 'LoadPower');
    const loadPower = num('HomeLoadPower', 'homeLoadPower', 'TotalLoadPower');
    const soc = num('SOC', 'soc', 'BatterySOC');
    const gridOnline = gridVoltage > 100 || Math.abs(gridPower) > 15;

    return res.status(200).json({
      configured: true,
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
    return res.status(500).json({
      configured: true,
      error: 'Ошибка запроса к Deye Cloud: ' + err.message
    });
  }
}
