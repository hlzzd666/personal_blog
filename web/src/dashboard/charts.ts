import { graphic, type EChartsCoreOption } from "echarts/core";
import type { DashboardOverview } from "../api/dashboard";
import { formatNumber } from "./data";

export const chartColors = ["#4bf2d8", "#2ec4b6", "#1f9d9b", "#2a7c8c", "#f0c162", "#ff7868", "#7bd389"] as const;

const canvas = "#f6ebd4";
const muted = "#9eb8be";
const coral = "#ff7868";
const brass = "#f0c162";
const rule = "rgba(135,210,199,.16)";
const mono = 'IBM Plex Mono, Microsoft YaHei, monospace';
const ui = 'Noto Sans SC, Microsoft YaHei, sans-serif';
const axis = {
  axisLine: { lineStyle: { color: rule } },
  axisTick: { show: false },
  axisLabel: { color: muted, fontSize: 10, fontFamily: mono, hideOverlap: true },
  splitLine: { lineStyle: { color: rule, type: "dashed" as const } },
};
const timeGrid = { show: true, lineStyle: { color: "rgba(74,196,182,.11)", type: "solid" } };
const tooltip = {
  renderMode: "richText",
  confine: true,
  backgroundColor: "#0b2634",
  borderColor: "#92774d",
  textStyle: { color: canvas, fontFamily: ui, fontSize: 12 },
};
const sky = (top: string, bottom: string) => new graphic.LinearGradient(0, 0, 0, 1, [
  { offset: 0, color: top },
  { offset: 1, color: bottom },
]);
const axisNumber = (value: number) => {
  if (value >= 10000) return formatNumber(value / 10000) + "万";
  if (value >= 1000) return formatNumber(value / 1000) + "k";
  return String(value);
};
const valueAxis = {
  ...axis, type: "value", minInterval: 1, splitNumber: 3,
  axisLabel: { ...axis.axisLabel, formatter: axisNumber },
};
const tagColors = [
  ["#16988a", "#07504f"], ["#178371", "#073d34"], ["#237683", "#123a49"],
  ["#9d793e", "#54401e"], ["#359274", "#16473e"], ["#a25343", "#542e2b"],
] as const;
const dayNames = ["日", "一", "二", "三", "四", "五", "六"];
const weekdays = [...dayNames.slice(1), dayNames[0]].map((day) => "周" + day);

export function dashboardChartOptions(data: DashboardOverview, reducedMotion: boolean) {
  const shared = {
    animation: !reducedMotion,
    animationDuration: 450,
    color: [...chartColors],
    textStyle: { fontFamily: ui, color: canvas },
    tooltip,
    aria: { enabled: true },
  };
  const { monthly_trend: months, categories, tags, visitor_trend: visitors, publishing_calendar: calendar } = data;
  const totalArticles = Math.max(1, data.kpis.total_articles);
  const peak = visitors.reduce<(typeof visitors)[number] | undefined>(
    (max, day) => !max || day.visits > max.visits ? day : max, undefined,
  );
  let cumulativeViews = 0;
  const viewsCurve = months.map((item) => {
    cumulativeViews += item.views;
    return { label: item.label, month: item.month, monthly: item.views, cumulative: cumulativeViews };
  });
  const peakMonth = viewsCurve.reduce<(typeof viewsCurve)[number] | undefined>(
    (max, item) => !max || item.cumulative > max.cumulative ? item : max, undefined,
  );
  const byDate = new Map(calendar.map((item) => [item.date, item]));
  const year = data.meta.year;
  const weekdayCounts = weekdays.map(() => 0);
  const activeDays = Array.from({ length: 12 }, () => 0);
  for (const date = new Date(Date.UTC(year, 0, 1)); date.getUTCFullYear() === year; date.setUTCDate(date.getUTCDate() + 1)) {
    const iso = date.toISOString().slice(0, 10);
    const count = byDate.get(iso)?.count ?? 0;
    const weekday = (date.getUTCDay() + 6) % weekdays.length;
    weekdayCounts[weekday] += count;
    if (count > 0) activeDays[date.getUTCMonth()]!++;
  }
  const peakActiveDays = Math.max(...activeDays);
  const peakWritingMonth = peakActiveDays > 0 ? activeDays.indexOf(peakActiveDays) : -1;
  const roseInterval = Math.max(1, Math.ceil(peakActiveDays / 3));
  const ringColor = "rgba(135,210,199,.12)";
  const articlesByMonth = new Map(months.map(({ month, articles }) => [month, articles]));

  return {
    monthly: {
      ...shared,
      grid: { left: 31, right: 38, top: 9, bottom: 23 },
      tooltip: { ...tooltip, trigger: "axis", axisPointer: { type: "shadow" } },
      xAxis: {
        ...axis, type: "category", data: months.map((item) => item.label),
        axisLabel: { ...axis.axisLabel, interval: 0 }, splitLine: timeGrid,
      },
      yAxis: [
        valueAxis,
        { ...valueAxis, splitLine: { show: false }, axisLabel: { ...valueAxis.axisLabel, color: "#eda386" } },
      ],
      series: [
        {
          type: "bar", name: "发文", barMaxWidth: 23, cursor: "pointer",
          itemStyle: {
            color: new graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "#64f5e0" }, { offset: .28, color: "#2ba8a5" }, { offset: 1, color: "#0e4957" },
            ]),
            borderRadius: [3, 3, 0, 0], borderColor: "#7cfce681", borderWidth: .8,
            shadowBlur: 7, shadowColor: "#38c9b044",
          },
          emphasis: { itemStyle: { shadowBlur: 10, shadowColor: "#2dd4bf85" } },
          data: months.map((item) => ({ value: item.articles, month: item.month })),
        },
        {
          type: "line", name: "阅读", yAxisIndex: 1, smooth: .28, symbol: "circle", symbolSize: 6, cursor: "pointer",
          lineStyle: { color: "#ff8b73", width: 2.5, shadowColor: "rgba(255,120,104,.65)", shadowBlur: 10 },
          itemStyle: { color: "#fff8e6", borderColor: coral, borderWidth: 1.5 },
          areaStyle: { color: sky("rgba(255,120,104,.18)", "rgba(255,120,104,0)") },
          data: months.map((item) => ({ value: item.views, month: item.month })),
        },
      ],
    },
    categories: {
      ...shared,
      series: [
        {
          type: "pie", name: "分类环", radius: ["92%", "93%"], silent: true, tooltip: { show: false },
          label: { show: false }, data: [{ value: 1, itemStyle: { color: "#87d2c755" } }],
        },
        {
          type: "pie", name: "文章分类", radius: ["57%", "89%"], stillShowZeroSum: false, cursor: "pointer",
          label: { show: false }, labelLine: { show: false },
          tooltip: { valueFormatter: (value: number) => formatNumber(value) + " 篇" },
          itemStyle: { borderColor: "#c7fff27a", borderWidth: .9, shadowBlur: 9, shadowColor: "#2dd4bf63" },
          emphasis: { scaleSize: 4 },
          data: categories.map((item, index) => ({
            name: item.name,
            value: item.articles,
            itemStyle: { color: chartColors[index % chartColors.length] },
          })),
        },
        {
          type: "pie", name: "内刻度", radius: ["52%", "53%"], silent: true, tooltip: { show: false },
          label: { show: false }, data: [{ value: 1, itemStyle: { color: "#e2bc7440" } }],
        },
      ],
    },
    tags: {
      ...shared,
      series: [{
        type: "treemap", name: "技术标签", left: 0, top: 0, right: 0, bottom: 0,
        roam: false, nodeClick: false, breadcrumb: { show: false }, sort: "desc", squareRatio: 1.12,
        itemStyle: { gapWidth: 2 },
        levels: [{ itemStyle: { borderColor: "#051f29", borderWidth: 0, gapWidth: 2 } }],
        label: {
          position: "insideTopLeft", padding: [6, 6], overflow: "truncate",
          formatter: (item: { name: string; value: number }) => {
            const pct = ((item.value / totalArticles) * 100).toFixed(1) + "%";
            return "{name|" + item.name + "}\n{pct|" + pct + "}\n{count|(" + formatNumber(item.value) + " 篇)}";
          },
          textShadowColor: "#031c23", textShadowBlur: 4,
          rich: {
            name: { color: "#fff8e6", fontSize: 12, fontWeight: 700, lineHeight: 16 },
            pct: { color: "#9cf9e8", fontFamily: mono, fontSize: 13, fontWeight: 700, lineHeight: 17 },
            count: { color: "#d5e8e6", fontFamily: mono, fontSize: 10, lineHeight: 14 },
          },
        },
        emphasis: { itemStyle: { borderColor: brass, shadowBlur: 10, shadowColor: "#87d2c77a" } },
        data: tags.slice(0, 10).map((item, index) => {
          const [light, dark] = tagColors[index % tagColors.length]!;
          return {
            name: item.name, value: item.count,
            itemStyle: {
              color: new graphic.LinearGradient(0, 0, 1, 1, [{ offset: 0, color: light }, { offset: 1, color: dark }]),
              borderColor: "rgba(135,210,199,.45)", borderWidth: 1,
            },
          };
        }),
      }],
    },
    viewsGrowth: {
      ...shared,
      grid: { left: 38, right: 20, top: 28, bottom: 22 },
      tooltip: {
        ...tooltip, trigger: "axis",
        formatter: (params: Array<{ dataIndex: number }>) => {
          const item = viewsCurve[params[0]?.dataIndex ?? 0];
          if (!item) return "";
          return `${year} 年 ${item.label}<br/>累计阅读：${formatNumber(item.cumulative)}<br/>当月新增：${formatNumber(item.monthly)}`;
        },
      },
      xAxis: {
        ...axis, type: "category", boundaryGap: false, splitLine: timeGrid,
        data: viewsCurve.map((item) => item.label),
        axisLabel: { ...axis.axisLabel, interval: 0 },
      },
      yAxis: valueAxis,
      series: [
        {
          type: "line", name: "累计阅读", smooth: 0.32, symbol: "circle", symbolSize: 5,
          lineStyle: { color: "#5df7df", width: 2.6, shadowBlur: 14, shadowColor: "rgba(93,247,223,.75)" },
          itemStyle: { color: "#c2fff5", borderColor: "#28b8a8", borderWidth: 1 },
          areaStyle: {
            color: new graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "rgba(75,242,216,.46)" },
              { offset: 0.65, color: "rgba(45,180,170,.16)" },
              { offset: 1, color: "rgba(10,55,66,.02)" },
            ]),
          },
          data: viewsCurve.map((item) => item.cumulative),
          markPoint: peakMonth && peakMonth.cumulative > 0 ? {
            symbol: "circle", symbolSize: 10,
            label: {
              formatter: () => "累计 " + axisNumber(peakMonth.cumulative),
              position: "top", distance: 6, color: "#ffe1d0", fontSize: 10, fontFamily: mono,
              backgroundColor: "#10262d", borderColor: "#ff8b73", borderWidth: 1, borderRadius: 4, padding: [3, 6],
            },
            itemStyle: { color: coral, borderColor: "#fff0d6", borderWidth: 1.5, shadowColor: coral, shadowBlur: 12 },
            data: [{ name: peakMonth.label, coord: [viewsCurve.indexOf(peakMonth), peakMonth.cumulative], value: peakMonth.cumulative }],
          } : undefined,
        },
      ],
    },
    visitors: {
      ...shared,
      grid: { left: 34, right: 23, top: 28, bottom: 22 },
      tooltip: { ...tooltip, trigger: "axis" },
      xAxis: {
        ...axis, type: "category", boundaryGap: false, splitLine: timeGrid,
        data: visitors.map((day) => day.date.slice(5).replace("-", ".")),
      },
      yAxis: valueAxis,
      series: [
        {
          type: "line", name: "访客访问", smooth: 0.28, showSymbol: false,
          lineStyle: { color: "#5df7df", width: 2.5, shadowBlur: 14, shadowColor: "rgba(93,247,223,.7)" },
          areaStyle: { color: sky("rgba(93,247,223,.42)", "rgba(93,247,223,.02)") },
          data: visitors.map((day) => day.visits),
          markPoint: peak && peak.visits > 0 ? {
            symbol: "circle", symbolSize: 10,
            label: {
              formatter: "峰值 {c}", position: "top", distance: 5, color: "#ffe1d0", fontSize: 10, fontFamily: mono,
              backgroundColor: "#10262d", borderColor: "#ff8b73", borderWidth: 1, borderRadius: 4, padding: [4, 6],
            },
            itemStyle: { color: coral, borderColor: "#fff0d6", borderWidth: 1.4, shadowColor: coral, shadowBlur: 12 },
            data: [{ name: peak.date, coord: [visitors.indexOf(peak), peak.visits], value: peak.visits }],
          } : undefined,
        },
        {
          type: "line", name: "独立 IP", showSymbol: false,
          lineStyle: { opacity: 0 }, itemStyle: { color: "#a0b9bd" },
          emphasis: { disabled: true }, data: visitors.map((day) => day.unique_ips),
        },
      ],
    },
    writingRose: {
      ...shared,
      tooltip: {
        ...tooltip, trigger: "item",
        formatter: ({ dataIndex, name, value }: { dataIndex: number; name: string; value: number }) => {
          return `${name} · 活跃 ${value} 天 · 发文 ${articlesByMonth.get(dataIndex + 1) ?? 0} 篇`;
        },
      },
      polar: { radius: ["18%", "86%"], center: ["50%", "52%"] },
      angleAxis: {
        type: "category", data: activeDays.map((_, index) => (index + 1) + "月"),
        startAngle: 90, clockwise: true, boundaryGap: true,
        axisLine: { show: true, lineStyle: { color: "rgba(240,193,98,.45)", width: 1 } },
        axisLabel: { color: muted, fontSize: 10, fontFamily: mono, interval: 0, margin: 2 },
        axisTick: { show: false },
        splitLine: { show: true, lineStyle: { color: "rgba(135,210,199,.10)" } },
      },
      radiusAxis: {
        type: "value", min: 0, max: 3 * roseInterval, interval: roseInterval, splitNumber: 3,
        axisLine: { show: false }, axisTick: { show: false }, axisLabel: { show: false },
        splitLine: {
          show: true,
          lineStyle: { color: ["transparent", ringColor, ringColor, ringColor], type: "dashed" },
        },
      },
      series: [{
        type: "bar", coordinateSystem: "polar", name: "活跃写作天数",
        roundCap: true, barWidth: "62%", cursor: "pointer",
        itemStyle: { shadowBlur: 10, shadowColor: "rgba(93,247,223,.35)" },
        data: activeDays.map((value, index) => {
          // 渐变方向与月份扇柱一致，由内圈指向外圈。
          const angle = (index + .5) * Math.PI / 6;
          const x = Math.sin(angle) / 2;
          const y = -Math.cos(angle) / 2;
          const highlight = index === peakWritingMonth;
          const color = new graphic.LinearGradient(.5 - x, .5 - y, .5 + x, .5 + y, [
            { offset: 0, color: highlight ? "#c8963e" : "#1e808a" },
            { offset: 1, color: highlight ? "#ffd875" : "#79e2d2" },
          ]);
          return { value, itemStyle: { color } };
        }),
      }],
    },
    weekdays: {
      ...shared,
      grid: { left: 31, right: 8, top: 12, bottom: 22 },
      tooltip: { ...tooltip, trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (value: number) => formatNumber(value) + " 篇" },
      xAxis: {
        ...axis, type: "category", data: weekdays,
        axisLabel: { ...axis.axisLabel, interval: 0, fontFamily: ui },
      },
      yAxis: valueAxis,
      series: [{
        type: "bar", name: "发文", data: weekdayCounts, barMaxWidth: 24,
        itemStyle: {
          color: sky("#79e2d2", "#124f5e"),
          borderRadius: [3, 3, 0, 0], shadowBlur: 8, shadowColor: "rgba(121, 226, 210, .27)",
        },
      }],
    },
  } satisfies Record<string, EChartsCoreOption>;
}
