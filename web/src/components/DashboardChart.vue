<script lang="ts">
import { use } from "echarts/core";
import { BarChart, LineChart, PieChart, TreemapChart, HeatmapChart } from "echarts/charts";
import {
  GridComponent, LegendComponent, TooltipComponent, CalendarComponent, VisualMapComponent,
  GraphicComponent, AriaComponent, MarkPointComponent, PolarComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

use([
  BarChart, LineChart, PieChart, TreemapChart, HeatmapChart, GridComponent, LegendComponent,
  TooltipComponent, CalendarComponent, VisualMapComponent, GraphicComponent, AriaComponent,
  MarkPointComponent, PolarComponent, CanvasRenderer,
]);

export type ChartSelection = { name: string; data: unknown; value: unknown };
</script>

<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from "vue";
import { init, type EChartsCoreOption, type EChartsType } from "echarts/core";

const props = defineProps<{ option?: EChartsCoreOption; label: string }>();
const emit = defineEmits<{ select: [selection: ChartSelection] }>();
const root = ref<HTMLElement>();
let chart: EChartsType | undefined;
let observer: ResizeObserver | undefined;
let frame = 0;

function measure() {
  if (!root.value || !root.value.clientWidth || !root.value.clientHeight || !props.option) return;
  if (chart) {
    chart.resize();
    return;
  }
  chart = init(root.value, undefined, { renderer: "canvas", devicePixelRatio: Math.min(window.devicePixelRatio, 2) });
  chart.setOption(props.option);
  chart.on("click", (event) => emit("select", { name: String(event.name ?? ""), data: event.data, value: event.value }));
}

function scheduleMeasure() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(measure);
}

watch(() => props.option, (option) => {
  if (!option) {
    chart?.dispose();
    chart = undefined;
  } else if (chart) {
    chart.setOption(option, { notMerge: true });
  } else {
    scheduleMeasure();
  }
}, { flush: "post" });

onMounted(() => {
  if (!root.value) return;
  observer = new ResizeObserver(scheduleMeasure);
  observer.observe(root.value);
  scheduleMeasure();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  observer?.disconnect();
  chart?.dispose();
});
</script>

<template>
  <div ref="root" class="dashboard-chart" role="img" :aria-label="label"></div>
</template>
