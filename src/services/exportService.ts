import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { domToPng } from 'modern-screenshot';

export function exportToExcel(
  sheets: Array<{ sheetName: string; rows: Record<string, unknown>[] }>,
  fileName: string
) {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(s.rows.length > 0 ? s.rows : [{ ملاحظة: 'لا توجد بيانات' }]);
    if (!ws['!views']) ws['!views'] = [];
    ws['!views'][0] = { rightToLeft: true };
    XLSX.utils.book_append_sheet(wb, ws, s.sheetName.slice(0, 31));
  }

  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export async function parseExcelFile(file: File): Promise<{
  headers: string[];
  rows: Record<string, string>[];
}> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.Sheets[wb.SheetNames[0]];
  if (!firstSheet) return { headers: [], rows: [] };

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, { header: 1, defval: '' });
  if (matrix.length === 0) return { headers: [], rows: [] };

  const headers = (matrix[0] as unknown[])
    .map((h) => String(h ?? '').trim())
    .filter((h) => h && h !== '__proto__' && h !== 'constructor' && h !== 'prototype');
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const rawRow = matrix[i] as unknown[];
    if (!rawRow || rawRow.every((cell) => String(cell ?? '').trim() === '')) continue;
    const obj: Record<string, string> = Object.create(null);
    headers.forEach((h, idx) => {
      obj[h] = String(rawRow[idx] ?? '').trim();
    });
    rows.push(obj);
  }

  return { headers, rows };
}

export async function exportHtmlElementToPdf(
  element: HTMLElement,
  fileName: string,
  orientation: 'portrait' | 'landscape' = 'portrait'
) {
  const dataUrl = await domToPng(element, {
    scale: 2,
    backgroundColor: '#ffffff',
  });

  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = (e) => reject(e);
    img.src = dataUrl;
  });

  const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const usableWidth = pageWidth - margin * 2;
  const imgHeight = (img.height * usableWidth) / img.width;

  let heightLeft = imgHeight;
  let position = margin;

  pdf.addImage(dataUrl, 'PNG', margin, position, usableWidth, imgHeight);
  heightLeft -= pageHeight - margin * 2;

  while (heightLeft > 0) {
    position = heightLeft - imgHeight + margin;
    pdf.addPage();
    pdf.addImage(dataUrl, 'PNG', margin, position, usableWidth, imgHeight);
    heightLeft -= pageHeight - margin * 2;
  }

  pdf.save(fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`);
}

export function buildPrintableReportNode(opts: {
  troopName: string;
  title: string;
  subtitle?: string;
  columns: string[];
  rows: (string | number)[][];
  summaryItems?: Array<{ label: string; value: string }>;
}): HTMLElement {
  const container = document.createElement('div');
  container.dir = 'rtl';
  container.style.width = '794px';
  container.style.padding = '32px';
  container.style.background = '#ffffff';
  container.style.color = '#18181b';
  container.style.fontFamily = "'IBM Plex Sans Arabic', 'Cairo', sans-serif";
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '0';

  const header = document.createElement('div');
  header.style.display = 'flex';
  header.style.justifyContent = 'space-between';
  header.style.alignItems = 'center';
  header.style.borderBottom = '2px solid #146C43';
  header.style.paddingBottom = '16px';
  header.style.marginBottom = '20px';

  const brandWrap = document.createElement('div');
  brandWrap.style.display = 'flex';
  brandWrap.style.alignItems = 'center';
  brandWrap.style.gap = '12px';

  const logoImg = document.createElement('img');
  logoImg.src = '/assets/aistudio/logo_3a4e2348.png';
  logoImg.alt = 'شعار جمعية الكشاف التونسي';
  logoImg.style.width = '54px';
  logoImg.style.height = '54px';
  logoImg.style.objectFit = 'contain';

  const titleWrap = document.createElement('div');
  const org = document.createElement('div');
  org.textContent = `الكشاف التونسي — ${opts.troopName}`;
  org.style.fontSize = '13px';
  org.style.color = '#146C43';
  org.style.fontWeight = '700';

  const h1 = document.createElement('h1');
  h1.textContent = opts.title;
  h1.style.fontSize = '22px';
  h1.style.fontWeight = '800';
  h1.style.margin = '4px 0 0 0';

  titleWrap.appendChild(org);
  titleWrap.appendChild(h1);
  if (opts.subtitle) {
    const sub = document.createElement('div');
    sub.textContent = opts.subtitle;
    sub.style.fontSize = '12px';
    sub.style.color = '#52525b';
    sub.style.marginTop = '4px';
    titleWrap.appendChild(sub);
  }

  brandWrap.appendChild(logoImg);
  brandWrap.appendChild(titleWrap);

  const dateBox = document.createElement('div');
  dateBox.textContent = `تاريخ الإصدار: ${new Date().toLocaleDateString('ar-TN')}`;
  dateBox.style.fontSize = '12px';
  dateBox.style.color = '#52525b';

  header.appendChild(brandWrap);
  header.appendChild(dateBox);
  container.appendChild(header);

  if (opts.summaryItems && opts.summaryItems.length > 0) {
    const grid = document.createElement('div');
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = `repeat(${Math.min(4, opts.summaryItems.length)}, 1fr)`;
    grid.style.gap = '12px';
    grid.style.marginBottom = '20px';
    for (const item of opts.summaryItems) {
      const box = document.createElement('div');
      box.style.border = '1px solid #e4e4e7';
      box.style.borderRadius = '8px';
      box.style.padding = '10px 12px';
      const lbl = document.createElement('div');
      lbl.textContent = item.label;
      lbl.style.fontSize = '11px';
      lbl.style.color = '#52525b';
      const val = document.createElement('div');
      val.textContent = item.value;
      val.style.fontSize = '15px';
      val.style.fontWeight = '700';
      val.style.marginTop = '4px';
      box.appendChild(lbl);
      box.appendChild(val);
      grid.appendChild(box);
    }
    container.appendChild(grid);
  }

  const table = document.createElement('table');
  table.style.width = '100%';
  table.style.borderCollapse = 'collapse';
  table.style.fontSize = '12px';

  const thead = document.createElement('thead');
  const trHead = document.createElement('tr');
  trHead.style.background = '#146C43';
  trHead.style.color = '#ffffff';
  for (const col of opts.columns) {
    const th = document.createElement('th');
    th.textContent = col;
    th.style.padding = '8px 10px';
    th.style.textAlign = 'right';
    th.style.border = '1px solid #146C43';
    trHead.appendChild(th);
  }
  thead.appendChild(trHead);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  opts.rows.forEach((r, idx) => {
    const tr = document.createElement('tr');
    tr.style.background = idx % 2 === 0 ? '#ffffff' : '#f4f4f5';
    for (const cell of r) {
      const td = document.createElement('td');
      td.textContent = String(cell ?? '');
      td.style.padding = '7px 10px';
      td.style.border = '1px solid #e4e4e7';
      td.style.textAlign = 'right';
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  container.appendChild(table);

  return container;
}
