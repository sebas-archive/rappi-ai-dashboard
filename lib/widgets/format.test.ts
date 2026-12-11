import { describe, expect, it } from "vitest";
import { formatValue, seriesColor, slug, toCsv, PALETTE_COLORS } from "./format";
import { StyleSchema, FormatSchema } from "./types";

const F = (o: object) => FormatSchema.parse(o);
describe("formato", () => {
  it("formatea números, compactos, % y duración", () => {
    expect(formatValue(1234.5, F({ decimals: 1 }))).toBe("1.234,5");
    expect(formatValue(4_250_000, F({ kind: "compact", decimals: 2 }))).toBe("4,25 M");
    expect(formatValue(94.678, F({ kind: "percent", decimals: 1 }))).toBe("94,7 %");
    expect(formatValue(135, F({ kind: "duration" }))).toBe("2 h 15 min");
    expect(formatValue(null, F({}))).toBe("—");
    expect(formatValue(5, F({ unit: " min", prefix: "~" }))).toBe("~5 min");
  });
  it("color: personalizado > severidad > paleta", () => {
    const s = StyleSchema.parse({ colors: { Lun: "#123456" } });
    expect(seriesColor(s, "Lun", 0)).toBe("#123456");
    expect(seriesColor(s, "Crítica", 0, "d:crit")).toBe("#ff453a");
    expect(seriesColor(s, "x", 2)).toBe(PALETTE_COLORS.rappi[2]);
  });
  it("CSV escapa comillas, comas y neutraliza fórmulas", () => {
    const c = toCsv(["a", "b"], [["x,y", '"q"'], ["=SUM(A1)", 3]]);
    expect(c).toContain('"x,y","""q"""');
    expect(c).toContain("'=SUM(A1)");
    expect(slug("Promedio por día")).toBe("promedio-por-dia");
  });
});
