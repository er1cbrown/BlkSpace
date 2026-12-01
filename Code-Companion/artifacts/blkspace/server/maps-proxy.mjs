import { HttpError } from "./http.mjs";

const PUBLIC_OSRM = "https://router.project-osrm.org";
const PHOTON = "https://photon.komoot.io/api/";

async function pull(url, timeoutMs = 8000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ac.signal,
      headers: { "user-agent": "BlkSpaceHouse/1" },
    });
    const text = await res.text();
    return { status: res.status, text };
  } catch {
    throw new HttpError(502, "The house map helper did not answer.");
  } finally {
    clearTimeout(timer);
  }
}

export async function proxyOsrm(reqUrl, env = {}) {
  const incoming = new URL(reqUrl, "http://internal");
  const suffix = incoming.pathname.replace(/^\/api\/maps\/osrm/, "") || "/";
  const upstream = String(env.OSRM_UPSTREAM || PUBLIC_OSRM).replace(/\/+$/, "");
  const target = `${upstream}${suffix}${incoming.search}`;
  const got = await pull(target);
  return got;
}

export async function proxySearch(query, near, env = {}) {
  const q = String(query || "").trim();
  if (!q) throw new HttpError(400, "Type a place to search.");
  const photon = new URL(env.PHOTON_UPSTREAM || PHOTON);
  photon.searchParams.set("q", q);
  photon.searchParams.set("limit", "5");
  if (near?.lat != null && near?.lon != null) {
    photon.searchParams.set("lat", String(near.lat));
    photon.searchParams.set("lon", String(near.lon));
  }
  const got = await pull(photon.toString());
  if (got.status >= 400) return got;
  let body;
  try {
    body = JSON.parse(got.text);
  } catch {
    throw new HttpError(502, "Search returned a body this app could not read.");
  }
  const features = Array.isArray(body?.features) ? body.features : [];
  const rows = [];
  for (const feature of features) {
    const coords = feature?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const props = feature.properties || {};
    const display = [props.name, props.street, props.city, props.state]
      .filter((part) => typeof part === "string" && part.trim())
      .slice(0, 3)
      .join(", ");
    rows.push({
      lat: String(lat),
      lon: String(lon),
      display_name: display || q,
    });
  }
  return { status: 200, text: JSON.stringify(rows) };
}
