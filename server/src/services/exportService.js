'use strict';
/** CSV and Excel export helpers (formula-injection safe). */
const ExcelJS = require('exceljs');

/** Prevent CSV/Excel formula injection by prefixing risky leading characters. */
function safeCell(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  const s = String(v);
  return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
}

function toCsv(columns, rows) {
  const esc = (v) => { const s = safeCell(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [columns.map((c) => esc(c.label)).join(',')];
  rows.forEach((r) => lines.push(columns.map((c) => esc(r[c.key])).join(',')));
  return `﻿${lines.join('\r\n')}`;
}

async function toXlsx(columns, rows, sheetName = 'Report') {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Business Dialer';
  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  ws.columns = columns.map((c) => ({ header: c.label, key: c.key, width: Math.min(40, Math.max(12, c.label.length + 4)) }));
  rows.forEach((r) => ws.addRow(Object.fromEntries(columns.map((c) => [c.key, typeof r[c.key] === 'number' ? r[c.key] : safeCell(r[c.key])]))));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  return wb.xlsx.writeBuffer();
}

async function send(res, { columns, rows, format = 'csv', fileName = 'export' }) {
  const safeName = fileName.replace(/[^\w.-]+/g, '_');
  if (format === 'xlsx') {
    const buf = await toXlsx(columns, rows, fileName);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.xlsx"`);
    return res.send(Buffer.from(buf));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}.csv"`);
  return res.send(toCsv(columns, rows));
}

module.exports = { toCsv, toXlsx, send, safeCell };
