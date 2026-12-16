const palette = [
  "#38e3ff",
  "#ffba63",
  "#a699ff",
  "#4ce4a1",
  "#ff8094",
  "#70a8ff",
];
const rad = Math.PI / 180,
  clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const camera = {
  lon: 111,
  lat: 27,
  zoom: 1,
  grid: true,
  tracks: true,
  drag: false,
  follow: false,
};
let textures,
  textureKey = "",
  surface = document.createElement("canvas"),
  stars = document.createElement("canvas"),
  picks = [];
Promise.all(
  ["earth.jpg", "clouds.png", "night.jpg"].map(async (name) => {
    let im = new Image();
    im.src = "/assets/" + name;
    await im.decode();
    const c = document.createElement("canvas");
    c.width = 2048;
    c.height = 1024;
    let ctx = c.getContext("2d");
    ctx.drawImage(im, 0, 0, 2048, 1024);
    return ctx.getImageData(0, 0, 2048, 1024).data;
  }),
).then((t) => {
  textures = t;
  draw();
});
function project(lon, lat) {
  let l = (lon - camera.lon) * rad,
    p = lat * rad,
    b = camera.lat * rad;
  const z = Math.cos(l) * Math.cos(p);
  return [
    Math.sin(l) * Math.cos(p),
    Math.sin(b) * z - Math.cos(b) * Math.sin(p),
    Math.cos(b) * z + Math.sin(b) * Math.sin(p),
  ];
}
// Orthographic projection, cached until the camera changes.
function raster(n) {
  const key = [n, camera.lon, camera.lat].join(":");
  if (textureKey === key) return;
  surface.width = surface.height = n;
  const ctx = surface.getContext("2d"),
    img = ctx.createImageData(n, n),
    pixels = img.data,
    [earth, cloud, night] = textures;
  const c = Math.cos(camera.lat * rad),
    s = Math.sin(camera.lat * rad);
  for (let j = 0; j < n; j++) {
    const y = (2 * j + 1) / n - 1;
    for (let i = 0; i < n; i++) {
      const x = (2 * i + 1) / n - 1,
        z2 = 1 - x * x - y * y;
      if (z2 <= 0) continue;
      const z = Math.sqrt(z2),
        u = Math.atan2(x, z * c + y * s),
        v = Math.asin(clamp(z * s - y * c, -1, 1));
      const k =
          4 *
          ((Math.floor((u / Math.PI / 2 + 0.5 + camera.lon / 360) * 2048) &
            2047) +
            2048 * clamp(Math.floor((0.5 - v / Math.PI) * 1024), 0, 1023)),
        a = (i + j * n) * 4;
      const light = clamp(0.68 * z - 0.54 * x - 0.36 * y + 0.29, 0.06, 1),
        rim = (1 - z) ** 3,
        water = earth[k + 2] > earth[k] * 1.36,
        glow = night[k] * (1 - light) * 1.9;
      const clouds = cloud[k + 3] * 0.71 * light,
        land = water ? 0 : 1;
      pixels[a] = earth[k] * light * 0.86 + clouds + rim * 48 + glow + 2;
      pixels[a + 1] =
        (earth[k + 1] * 1.07 + land * 16 + 12) * light +
        clouds +
        rim * 142 +
        glow * 0.76 +
        9;
      pixels[a + 2] =
        (earth[k + 2] * 1.26 + land * 22 + 27) * light +
        clouds +
        rim * 235 +
        glow * 0.4 +
        23;
      pixels[a + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  textureKey = key;
}
function safePos(s, t) {
  try {
    return position(s, t);
  } catch {
    return null;
  }
}
function draw() {
  const canvas = document.querySelector("#world");
  if (!canvas || !textures || !state) return;
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    d = Math.min(2, devicePixelRatio);
  if (!w || !h) return;
  if (
    canvas.width !== Math.round(w * d) ||
    canvas.height !== Math.round(h * d)
  ) {
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
    stars.width = canvas.width;
    stars.height = canvas.height;
    const a = stars.getContext("2d");
    a.scale(d, d);
    for (let i = 0; i < (w * h) / 310; i++) {
      a.fillStyle = "rgba(175,218,255," + Math.random() * 0.55 + ")";
      a.beginPath();
      a.arc(Math.random() * w, Math.random() * h, Math.random() * 0.86, 0, 7);
      a.fill();
    }
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(stars, 0, 0, w, h);
  const r = Math.min(h * 0.444, w * 0.378) * camera.zoom,
    X = w * 0.5,
    Y = h * 0.515;
  const t = simTime(),
    sat = selected(),
    p = sat && safePos(sat, t);
  if (p && camera.follow) {
    camera.lon = Math.round(p.lon * 4) / 4;
    camera.lat = Math.round(p.lat * 4) / 4;
  }
  raster(
    camera.drag ? 260 : Math.round(Math.min(1100, 2 * r * Math.max(d, 1.55))),
  );
  ctx.save();
  ctx.shadowColor = "#237dd6";
  ctx.shadowBlur = 36 * d;
  ctx.drawImage(surface, X - r, Y - r, 2 * r, 2 * r);
  ctx.restore();
  function circle(x, y, r, col, fill = false) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    if (fill) {
      ctx.fillStyle = col;
      ctx.fill();
    } else {
      ctx.strokeStyle = col;
      ctx.stroke();
    }
  }
  ctx.lineWidth = 1;
  circle(X, Y, r, "#6fcbff99");
  function curve(points, color, width, dash = []) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.setLineDash(dash);
    let visible = false;
    for (const [x, y, z] of points) {
      if (z < 0) {
        visible = false;
        continue;
      }
      ctx[visible ? "lineTo" : "moveTo"](X + x * r, Y + y * r);
      visible = true;
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (camera.grid) {
    for (let i = -75; i <= 75; i += 15)
      curve(
        Array.from({ length: 181 }, (_, j) => project(j * 2, i)),
        "#b2dfff38",
        0.6,
      );
    for (let i = 0; i < 360; i += 15)
      curve(
        Array.from({ length: 91 }, (_, j) => project(i, j * 2 - 90)),
        "#b2dfff38",
        0.6,
      );
  }
  picks = [];
  if (pin) {
    const [u, v, z] = project(pin.lon, pin.lat),
      x = X + u * r,
      y = Y + v * r;
    if (z > 0) {
      ctx.lineWidth = 2;
      circle(x, y, 11, "#ffbb72");
      circle(x, y, 4, "#ffbb72", true);
      ctx.fillStyle = "#121a27ee";
      ctx.fillRect(x - 62, y + 14, 124, 22);
      ctx.fillStyle = "#ffca8a";
      ctx.font = "12px sans-serif";
      ctx.fillText(pin.name.slice(0, 9), x - 55, y + 30);
    }
  }
  const shown = state.satellites
    .map((s, i) => ({
      s,
      pos: safePos(s, t),
      color: palette[i % palette.length],
    }))
    .filter((a) => a.pos && (!solo || a.s === sat))
    .sort((a, b) => Number(a.s === sat) - Number(b.s === sat));
  for (const { s, pos, color } of shown) {
    const active = s === sat;
    if (camera.tracks && (shown.length < 25 || active)) {
      const arr = [];
      for (let j = -80; j <= 80; j++) {
        const a = safePos(s, t + (j * pos.period * 60000) / 160);
        arr.push(a ? project(a.lon, a.lat) : [0, 0, -1]);
      }
      curve(arr.slice(0, 81), color + "ab", active ? 1.7 : 1, [4, 4]);
      curve(
        arr.slice(80),
        color + (active ? "ff" : "c9"),
        active ? 2.35 : 1.55,
      );
    }
  }
  let rects = [];
  for (const { s, pos, color } of shown.reverse()) {
    let [x, y, z] = project(pos.lon, pos.lat);
    if (z < 0) continue;
    x = X + x * r;
    y = Y + y * r;
    const active = s === sat;
    ctx.lineWidth = 1;
    circle(x, y, active ? 12 : 8, color + "43", true);
    circle(x, y, active ? 9 : 6, color);
    circle(x, y, 4, color, true);
    circle(x, y, 1.8, "white", true);
    ctx.font = '600 12px "Microsoft YaHei", sans-serif';
    const label = s.name.slice(0, 10),
      lw = ctx.measureText(label).width + 21;
    let l,
      top,
      placed = false;
    outer: for (let dy of [-31, 8, -59, 36, -87, 64]) {
      for (let side of x > X + 45 ? [-1, 1] : [1, -1]) {
        l = x + (side === 1 ? 12 : -lw - 12);
        top = y + dy;
        if (l < 4 || top < 4 || l + lw > w - 5 || top + 25 > h) continue;
        if (
          rects.some(
            ([a, b, c]) =>
              a < l + lw + 4 && a + c + 4 > l && Math.abs(b - top) < 28,
          )
        )
          continue;
        if (
          shown.some((other) => {
            const [u, v, z] = project(other.pos.lon, other.pos.lat);
            return (
              z >= 0 &&
              X + u * r > l - 10 &&
              X + u * r < l + lw + 10 &&
              Y + v * r > top - 10 &&
              Y + v * r < top + 34
            );
          })
        )
          continue;
        placed = true;
        break outer;
      }
    }
    if (!placed && active) {
      l = clamp(x + 12, 4, w - lw - 4);
      top = clamp(y - 30, 4, h - 25);
      placed = true;
    }
    if (!placed || (shown.length > 20 && !active)) {
      picks.push([x - 9, y - 9, 18, 18, s.id]);
      continue;
    }
    rects.push([l, top, lw]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(l + (x > l ? lw : 0), top + 12);
    ctx.strokeStyle = color + "ad";
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(l, top, lw, 24, 5);
    ctx.fillStyle = active ? "#083347ef" : "#06131ce8";
    ctx.fill();
    ctx.strokeStyle = color + (active ? "fc" : "88");
    ctx.stroke();
    ctx.fillStyle = active ? "white" : color;
    ctx.fillText(label, l + 10, top + 16);
    picks.push([l, top, lw, 24, s.id], [x - 12, y - 12, 24, 24, s.id]);
  }
}
function bindGlobe() {
  const el = document.querySelector("#world");
  if (!el) return;
  let start;
  el.onpointerdown = (e) => {
    start = [e.clientX, e.clientY, camera.lon, camera.lat];
    el.setPointerCapture(e.pointerId);
  };
  el.onpointermove = (e) => {
    if (!start) return;
    const dx = e.clientX - start[0],
      dy = e.clientY - start[1];
    if (Math.hypot(dx, dy) < 4) return;
    camera.drag = true;
    camera.follow = false;
    const follow = document.querySelector('[data-a="follow"]');
    if (follow) follow.innerHTML = icon("crosshair", 17) + "跟随卫星";
    camera.lon = start[2] - (dx * 0.29) / camera.zoom;
    camera.lat = clamp(start[3] + (dy * 0.29) / camera.zoom, -89, 89);
    draw();
  };
  el.onpointerup = (e) => {
    if (!camera.drag) {
      const a = picks.find(
        ([x, y, w, h]) =>
          e.offsetX >= x &&
          e.offsetX <= x + w &&
          e.offsetY >= y &&
          e.offsetY <= y + h,
      );
      if (a) pick(a[4], false);
    }
    start = null;
    camera.drag = false;
    draw();
  };
  el.onpointercancel = () => {
    start = null;
    camera.drag = false;
    draw();
  };
  el.onwheel = (e) => {
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1.14 : 0.88);
  };
  draw();
}
function zoom(n) {
  camera.zoom = clamp(camera.zoom * n, 0.58, 3.2);
  draw();
}
window.addEventListener("resize", () => draw());
