// Both the API and the browser use the same position calculation.
(function (root) {
  const lib =
    typeof module === "object"
      ? require("./assets/satellite.js")
      : root.satellite;
  const D = Math.PI / 180,
    R = 6371,
    wrap = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
  const cache = new Map();
  function position(s, time) {
    const date = new Date(time);
    if (s.line1 && s.line2) {
      let key = s.line1 + s.line2;
      if (!cache.has(key)) cache.set(key, lib.twoline2satrec(s.line1, s.line2));
      const rec = cache.get(key),
        p = lib.propagate(rec, date);
      if (!p || !p.position || rec.error) throw Error("轨道数据不可用");
      let g = lib.eciToGeodetic(p.position, lib.gstime(date)),
        v = p.velocity;
      if (!Number.isFinite(g.height) || g.height < 0)
        throw Error("轨道数据不可用");
      return {
        lat: g.latitude / D,
        lon: g.longitude / D,
        alt: g.height,
        speed: Math.hypot(v.x, v.y, v.z),
        period: (2 * Math.PI) / rec.no,
        mode: "SGP4",
        epoch: new Date((rec.jdsatepoch - 2440587.5) * 86400000).toISOString(),
      };
    }
    const r = R + s.alt,
      speed = Math.sqrt(398600.4418 / r),
      dt = (date - Date.parse(s.epoch)) / 1000,
      inc = s.inc * D;
    const u = Math.asin(
        Math.max(-1, Math.min(1, Math.sin(s.lat * D) / Math.sin(inc))),
      ),
      phase = u + (dt * speed) / r;
    const angle = (x) =>
      Math.atan2(Math.cos(inc) * Math.sin(x), Math.cos(x)) / D;
    return {
      lat: Math.asin(Math.sin(inc) * Math.sin(phase)) / D,
      lon: wrap(s.lon + angle(phase) - angle(u) - (dt * 360) / 86164),
      alt: s.alt,
      speed,
      period: (2 * Math.PI * r) / speed / 60,
      mode: "圆轨道估算",
      epoch: s.epoch,
    };
  }
  if (typeof module === "object") module.exports = position;
  else root.position = position;
})(globalThis);
