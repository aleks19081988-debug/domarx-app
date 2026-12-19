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

  // Если ключи облака ещё не заданы — отдаём безопасный ответ без падения фронта
  if (!DEYE_APP_ID || !DEYE_APP_SECRET || !DEYE_DEVICE_SN) {
    return res.status(200).json({
      configured: false,
      message: 'Не заданы переменные DEYE_APP_ID, DEYE_APP_SECRET или DEYE_DEVICE_SN в Vercel'
    });
  }

  try {
    // 1. Получаем токен доступа к Deye Cloud API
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

    // 2. Запрашиваем актуальные данные устройства по серийному номеру
    const devRes = await fetch(`${DEYE_API_BASE}/v1.0/device/latest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        deviceSnList: [DEYE_DEVICE_SN]
      })
    });
    const devData = await devRes.json();
    const device = devData?.deviceDataList?.[0] || devData?.data?.[0] || {};

    // Пытаемся определить наличие внешней сети по типовым полям телеметрии Deye
    const rawMap = Object.fromEntries(
      (Array.isArray(device.dataList) ? device.dataList : []).map(item => [item.key, item.value])
    );

    const gridPower = Number(rawMap.GridPower ?? rawMap.gridPower ?? device.gridPower ?? 0);
    const gridVoltage = Number(rawMap.GridVoltage ?? rawMap.gridVoltage ?? rawMap.UAC ?? 0);
    const soc = rawMap.SOC ?? rawMap.soc ?? null;
    const gridOnline = gridVoltage > 100 || Math.abs(gridPower) > 15;

    return res.status(200).json({
      configured: true,
      gridOnline,
      gridPower,
      gridVoltage,
      soc,
      updatedAt: new Date().toISOString()
    });
  } catch (err) {
    return res.status(500).json({
      configured: true,
      error: 'Ошибка запроса к Deye Cloud: ' + err.message
    });
  }
}
