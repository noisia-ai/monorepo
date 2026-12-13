import * as echarts from "echarts/core";

import {
  BarChart,
  GraphChart,
  HeatmapChart,
  TreemapChart,
  LineChart,
  PieChart,
  ScatterChart
} from "echarts/charts";
import {
  AriaComponent,
  DatasetComponent,
  GraphicComponent,
  GridComponent,
  LegendComponent,
  VisualMapComponent,
  TooltipComponent
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([
  AriaComponent,
  BarChart,
  CanvasRenderer,
  DatasetComponent,
  GraphicComponent,
  GraphChart,
  HeatmapChart,
  TreemapChart,
  GridComponent,
  LegendComponent,
  LineChart,
  PieChart,
  ScatterChart,
  VisualMapComponent,
  TooltipComponent
]);

export { init } from "echarts/core";
