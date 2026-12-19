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
    DEYE_DEVICE_SN
  } = process.env;

  if (!DEYE_APP_ID || !DEYE_APP_SECRET || !DEYE_DEVICE_SN || !DEYE_EMAIL || !DEYE_PASSWORD) {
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

    const sn = String(DEYE_DEVICE_SN).replace(/[^A-Za-z0-9_-]/g, '');
    const devRes = await fetch(`${base}/v1.0/device/latest`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ deviceSnList: [sn] })
    });
    const devData = await devRes.json();
    const device = devData?.deviceDataList?.[0] || devData?.data?.[0] || {};
    const list = Array.isArray(device.dataList) ? device.dataList : [];

    let devicesList = null;
    let stationsList = null;

    if (list.length === 0) {
      const [listRes, stRes] = await Promise.all([
        fetch(`${base}/v1.0/device/list`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ page: 1, size: 20 })
        }),
        fetch(`${base}/v1.0/station/list`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ page: 1, size: 20 })
        })
      ]);
      devicesList = await listRes.json();
      stationsList = await stRes.json();
    }

    const rawMap = Object.fromEntries(list.map(i => [i.key, i.value]));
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
      updatedAt: new Date().toISOString(),
      debugCount: list.length,
      debugMsg: devData?.msg || devData?.message || null,
      debugLatest: list.length === 0 ? devData : undefined,
      debugDevices: list.length === 0 ? devicesList : undefined,
      debugStations: list.length === 0 ? stationsList : undefined
    });
  } catch (err) {
    return res.status(500).json({ configured: true, error: err.message });
  }
}
