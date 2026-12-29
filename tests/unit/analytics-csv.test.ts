import { describe, expect, it } from "vitest";
import { buildCsvDocument, escapeCsvCell } from "@/lib/analytics/csv";

describe("CSV export escaping & formula-injection guard", () => {
  it("prefixes potentially dangerous formula cells with a single quote", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe('"\'=CMD|\' /C calc\'!A0"');
    expect(escapeCsvCell("+1+2")).toBe('"\'+1+2"');
    expect(escapeCsvCell("-100")).toBe('"\'-100"');
    expect(escapeCsvCell("@SUM(A1:A2)")).toBe('"\'@SUM(A1:A2)"');
  });

  it("escapes embedded double quotes and builds CRLF rows", () => {
    const doc = buildCsvDocument(["Title", "Amount"], [['Cook "Asha"', "100.00"]]);
    expect(doc).toBe('"Title","Amount"\r\n"Cook ""Asha""","100.00"');
  });
});
