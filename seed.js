module.exports = () => {
  const iso = (m) => new Date(Date.now() + m * 60000).toISOString();
  const satellites = [
    "天绘一号",
    "海澜二号",
    "云瞳三号",
    "星河四号",
    "澄光五号",
    "远望六号",
  ].map((name, i) => ({
    name,
    id: "RS-0" + (i + 1),
    sensor: ["多光谱", "SAR", "高光谱", "全色", "多光谱", "SAR"][i],
    status: i === 5 ? "维护中" : "可用",
    alt: [536, 612, 503, 582, 647, 510][i],
    inc: [97.5, 56, 105, 66, 85, 70][i],
    lon: [113, 144, 88, 122, 76, 159][i],
    lat: [32, 10, 4, 58, 49, 39][i],
    epoch: iso(0),
    resolution: [2, 3, 10, 1, 5, 2][i],
    note: "演示星，轨道参数为模拟值",
  }));
  const images = [
    "长江中游 · 武汉城区",
    "鄱阳湖 · 北部水系",
    "洞庭湖 · 水体掩膜",
    "珠江流域 · 云层覆盖",
    "澜沧江 · 推扫条带",
    "闽江流域 · 上游",
  ].map((name, i) => ({
    name,
    id: "IMG-00" + (i + 1),
    sensor: i === 2 ? "掩膜" : "多光谱",
    date: iso(-1440 * (i + 1)).slice(0, 10),
    resolution: 2,
    cloud: [4, 2, 0, 62, 18, 45][i],
    lon: [114.3, 116.2, 112.9, 113.1, 100.2, 118.2][i],
    lat: [30.5, 29.4, 29.2, 23.1, 23.5, 26.4][i],
    preview:
      "/assets/" +
      ["city", "clear", "mask", "cloud", "raw", "storm"][i] +
      ".png",
    uri: "demo://scene/" + (i + 1),
    note: "演示元数据，配图取自项目 PPT，非实测影像",
  }));
  const models = [
    "水体分割",
    "云层检测",
    "船舶检测",
    "地表变化检测",
    "影像超分辨率",
  ].map((name, i) => ({
    id: "MD-0" + (i + 1),
    name,
    kind: ["语义分割", "云判", "目标检测", "变化检测", "超分辨率"][i],
    version: "1." + i + ".0",
    sensor: i === 2 ? "SAR" : "多光谱",
    uri: "demo://model/" + i,
    status: i === 4 ? "停用" : "启用",
    note: "模型登记示例，无推理服务",
  }));
  const tasks = [
    "长江流域水体监测",
    "东海近岸成像",
    "洞庭湖水质观测",
    "珠三角城市变化监测",
    "武汉城区水体提取",
    "黄海海域巡查",
    "鄱阳湖水体提取",
  ].map((name, i) => ({
    id: "T-10" + (21 + i),
    name,
    kind: [4, 6].includes(i) ? "视觉分析" : "观测调度",
    satellite: ["RS-01", "RS-02", "RS-03", "RS-01", "", "RS-02", ""][i],
    image: i === 4 ? "IMG-001" : i === 6 ? "IMG-002" : "",
    model: [4, 6].includes(i) ? "MD-01" : "",
    status: [
      "进行中",
      "已计划",
      "已计划",
      "已计划",
      "待审核",
      "已完成",
      "已完成",
    ][i],
    start: iso([-3, 18, 29, 76, 95, -130, -155][i]),
    end: iso([9, 27, 46, 92, 103, -118, -138][i]),
    priority: i === 0 ? "高" : "普通",
    source: i === 4 ? "Agent" : "人工",
    note: "演示任务",
  }));
  return { satellites, images, models, tasks, logs: [], revision: 1 };
};
