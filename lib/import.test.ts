import { describe, expect, it } from "vitest";
import { checkFile, parseHeader, validateAvailability } from "./import";

const H = (d: string) => `Sun Feb 01 2026 ${d} GMT-0500 (hora estándar de Colombia)`;
const head = ["Plot name", "metric (sf_metric)", "Value Prefix", "Value Suffix", H("06:59:40"), H("06:59:50")];

describe("import", () => {
  it("parsea cabeceras de fecha a epoch UTC", () => { expect(parseHeader(H("06:59:40"))).toBe(Date.UTC(2026, 1, 1, 11, 59, 40) / 1000); expect(parseHeader("hola")).toBeNull(); });
  it("valida un CSV correcto y cuenta lecturas", () => {
    const r = validateAvailability([head, ["A", "m", "", "", "10", "20"]], { from: Date.UTC(2026, 1, 1, 11, 59, 45) / 1000, to: 9e12 });
    expect(r.ok).toBe(true); expect(r.records).toBe(2); expect(r.inRange).toBe(1); expect(r.outOfRange).toBe(1);
  });
  it("rechaza estructura incorrecta y valores no numéricos sin lanzar", () => {
    expect(validateAvailability([["a", "b"], ["1", "2"]]).ok).toBe(false);
    const r = validateAvailability([head, ["A", "m", "", "", "x", "5"]]);
    expect(r.invalid).toBe(1); expect(r.ok).toBe(false);
  });
  it("valida el archivo antes de leerlo", () => {
    expect(checkFile({ name: "a.xlsx", size: 5 })).toMatch(/XLSX/);
    expect(checkFile({ name: "a.txt", size: 5 })).toMatch(/no admitido/);
    expect(checkFile({ name: "a.csv", size: 0 })).toMatch(/vacío/);
    expect(checkFile({ name: "a.csv", size: 99e6 })).toMatch(/máximo/);
    expect(checkFile({ name: "a.csv", size: 10 })).toBeNull();
  });
});
