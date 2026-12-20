import * as echarts from "echarts/core";
import { MapChart } from "echarts/charts";
import { GeoComponent } from "echarts/components";
import { mexico, mapName } from "./geo";

echarts.use([MapChart,GeoComponent]);
echarts.registerMap(mapName,mexico());
