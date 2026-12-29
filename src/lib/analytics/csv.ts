/**
 * Neutralizes CSV formula injection (`=`, `+`, `-`, `@`, tab, CR) and quotes RFC 4180 cells.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(raw);
  const guarded = needsFormulaGuard ? `'${raw}` : raw;
  const escaped = guarded.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildCsvDocument(
  headers: string[],
  rows: (string | number | null | undefined)[][]
): string {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  return [headerLine, ...bodyLines].join("\r\n");
}
