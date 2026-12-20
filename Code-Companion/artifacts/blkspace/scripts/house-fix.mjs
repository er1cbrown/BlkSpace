/** Turn a Windows location sample into the gpsd TPV the map already reads. */

export function tpvFromWindows(sample, now = new Date()) {
  const empty = { class: "TPV", mode: 0, lat: null, lon: null, time: null };
  if (!sample || typeof sample !== "object" || sample.denied) return empty;
  const lat = Number(sample.lat);
  const lon = Number(sample.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return empty;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return empty;
  const alt = Number(sample.alt);
  return {
    class: "TPV",
    mode: Number.isFinite(alt) ? 3 : 2,
    lat,
    lon,
    time: now.toISOString(),
  };
}

export function parseWindowsLine(line, now = new Date()) {
  const text = String(line || "").trim();
  if (!text) return null;
  try {
    return tpvFromWindows(JSON.parse(text), now);
  } catch {
    return null;
  }
}
