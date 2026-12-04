import { gunzipSync } from "node:zlib";
import { naturalEarthBasemap } from "./itinerary-basemap-data";

type Coordinate = [number, number];
type Point = { x: number; y: number };
type Bounds = [number, number, number, number];
type Feature = [Bounds, Coordinate[][]];
type Layer = { land: Feature[]; borders: Feature[] };
type Basemap = { world: Layer; eastAsia: Layer; japan: Layer };
let cached: Basemap | undefined;
const regionalBounds: Bounds = [96, 15, 128, 40];

export function drawItineraryBasemap(pdf: PDFKit.PDFDocument, view: Bounds, project: (lon: number, lat: number) => Point) {
    const data = cached ??= JSON.parse(gunzipSync(Buffer.from(naturalEarthBasemap, "base64")).toString("utf8")) as Basemap;
    const [west, south, east, north] = view;
    const [rw, rs, re, rn] = regionalBounds;
    const regionFits = west > rw && south > rs && east < re && north < rn;
    const japanFits = west > 119 && south > 27 && east < 153 && north < 47;
    const layer = regionFits ? data.eastAsia : japanFits ?
        {land:data.japan.land,borders:data.world.borders} : data.world;
    const visible = ([minX, minY, maxX, maxY]: Bounds) => maxX >= west && minX <= east && maxY >= south && minY <= north;
    function trace(points: Coordinate[], close: boolean) {
        points.forEach(([lon, lat], index) => {
            const { x, y } = project(lon, lat);
            if (index) pdf.lineTo(x, y); else pdf.moveTo(x, y);
        });
        if (close) pdf.closePath();
    }
    pdf.lineJoin("round").lineWidth(0.65);
    for (const [bounds, rings] of layer.land) {
        if (!visible(bounds)) continue;
        rings.forEach(ring => trace(ring, true));
        pdf.fillAndStroke("#F2F1DF", "#9CB4AE", "even-odd");
    }
    pdf.lineWidth(0.75).strokeColor("#A7A490").dash(2, { space: 2 });
    for (const [bounds, paths] of layer.borders) {
        if (!visible(bounds)) continue;
        paths.forEach(path => trace(path, false));
        pdf.stroke();
    }
    pdf.undash();
}
