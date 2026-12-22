export interface ExcelColumn {
  header: string;
  key: string;
  align?: 'left' | 'center' | 'right';
  numFmt?: string;
}

/**
 * Exports rows to an `.xlsx` file with thin borders, bold centered headers, and auto-fitted column widths.
 */
export async function exportToExcel(
  sheetName: string,
  fileNamePrefix: string,
  columns: ExcelColumn[],
  rows: Record<string, any>[]
) {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet(sheetName);

  ws.columns = columns.map(c => ({
    header: c.header,
    key: c.key,
    width: Math.max(c.header.length + 4, 12)
  }));

  const thinBorder = {
    top: { style: 'thin' as const, color: { argb: 'FF334155' } },
    left: { style: 'thin' as const, color: { argb: 'FF334155' } },
    bottom: { style: 'thin' as const, color: { argb: 'FF334155' } },
    right: { style: 'thin' as const, color: { argb: 'FF334155' } }
  };

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true };
  headerRow.height = 20;
  for (let col = 1; col <= columns.length; col++) {
    const cell = headerRow.getCell(col);
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  }

  rows.forEach(rowData => {
    const added = ws.addRow(rowData);
    columns.forEach((colDef, idx) => {
      const cell = added.getCell(idx + 1);
      cell.border = thinBorder;
      if (colDef.numFmt) {
        cell.numFmt = colDef.numFmt;
      }
      cell.alignment = { vertical: 'middle', horizontal: colDef.align || 'left' };
    });
  });

  columns.forEach((colDef, idx) => {
    let maxLen = colDef.header.length;
    rows.forEach(row => {
      const rawVal = row[colDef.key];
      let strVal = '';
      if (rawVal !== null && rawVal !== undefined) {
        if (colDef.numFmt && typeof rawVal === 'number') {
          strVal = rawVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
        } else {
          strVal = String(rawVal);
        }
      }
      if (strVal.length > maxLen) maxLen = strVal.length;
    });
    ws.getColumn(idx + 1).width = Math.min(Math.max(maxLen + 4, 12), 55);
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${fileNamePrefix}_${new Date().toISOString().split('T')[0]}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

