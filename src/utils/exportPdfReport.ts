import type { AnalyticsResponse, DailyLog, DailyRatesResponse, FeedStockTxn } from '../types';
import { fmtNum, fmtRupees, fmtTons, formatFullDate, formatShortDate, splitEggsToTrays } from './format';

interface ExportPdfOptions {
  farmLabel: string;
  shedLabel: string;
  from: string;
  to: string;
  analytics: AnalyticsResponse | null;
  dailyRates: DailyRatesResponse | null;
  logs: DailyLog[];
  feedTxns: FeedStockTxn[];
}

function esc(val: string | number | null | undefined): string {
  const s = val == null ? '' : String(val);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportPdfReport({
  farmLabel,
  shedLabel,
  from,
  to,
  analytics,
  dailyRates,
  logs,
  feedTxns,
}: ExportPdfOptions) {
  const kpis = analytics?.kpis;
  const goodEggs = kpis?.goodEggs ?? 0;
  const brokenEggs = kpis?.brokenEggs ?? 0;
  const goodSplit = splitEggsToTrays(goodEggs);
  const totalRev = kpis?.totalEggRevenue ?? 0;
  const totalFeedCost = kpis?.totalFeedCost ?? 0;
  const totalProfit = kpis?.totalProfit ?? 0;

  const rateRows = [...(dailyRates?.dailyRows || [])].sort((a, b) => a.date.localeCompare(b.date));
  const filteredTxns = (feedTxns || []).filter((tx) => tx.txn_date >= from && tx.txn_date <= to);
  const sortedLogs = [...(logs || [])].sort((a, b) =>
    a.log_date === b.log_date ? a.shed_code.localeCompare(b.shed_code) : a.log_date.localeCompare(b.log_date)
  );
  const compFarms = analytics?.farmComparison || [];
  const compSheds = analytics?.shedComparison || [];

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Beyond AgriTech Report (${esc(from)} to ${esc(to)})</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Telugu", "Noto Sans Devanagari", Arial, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 16px;
      font-size: 11px;
      line-height: 1.35;
      background: #fff;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #047857;
      padding-bottom: 10px;
      margin-bottom: 14px;
    }
    .brand { font-size: 20px; font-weight: 700; color: #065f46; }
    .sub { font-size: 11px; color: #475569; margin-top: 2px; }
    .meta { text-align: right; font-size: 11px; color: #334155; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 16px;
    }
    .kpi {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      background: #f8fafc;
    }
    .kpi.profit { border-color: #a7f3d0; background: #ecfdf5; }
    .kpi.loss { border-color: #fecdd3; background: #fff1f2; }
    .kpi-label { font-size: 10px; color: #64748b; text-transform: uppercase; letter-spacing: 0.03em; }
    .kpi-val { font-size: 15px; font-weight: 700; margin-top: 2px; color: #0f172a; }
    h2 {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #065f46;
      margin: 14px 0 6px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 3px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
      font-size: 10px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 5px 6px;
      text-align: left;
      vertical-align: top;
    }
    th { background: #f1f5f9; font-weight: 600; color: #334155; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pos { color: #047857; font-weight: 600; }
    .neg { color: #be123c; font-weight: 600; }
    .section { page-break-inside: avoid; }
    .footer {
      margin-top: 16px;
      padding-top: 6px;
      border-top: 1px solid #e2e8f0;
      font-size: 9px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
    .print-bar {
      background: #0f172a;
      color: #fff;
      padding: 10px 16px;
      margin: -16px -16px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
    }
    .print-btn {
      background: #059669;
      color: #fff;
      border: 0;
      border-radius: 6px;
      padding: 7px 14px;
      font-weight: 600;
      cursor: pointer;
    }
    @media print {
      body { padding: 0; }
      .print-bar { display: none; }
    }
  </style>
</head>
<body>
  <div class="print-bar">
    <span><strong>Beyond AgriTech</strong> — Ready to save as PDF (choose "Save as PDF" in destination)</span>
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>

  <div class="header">
    <div>
      <div class="brand">Beyond AgriTech</div>
      <div class="sub">Poultry Farm Performance &amp; Daily Profit Report</div>
    </div>
    <div class="meta">
      <div><strong>Farm:</strong> ${esc(farmLabel)} &nbsp;|&nbsp; <strong>Shed:</strong> ${esc(shedLabel)}</div>
      <div><strong>Period:</strong> ${esc(formatFullDate(from))} to ${esc(formatFullDate(to))}</div>
      <div><strong>Generated:</strong> ${esc(new Date().toLocaleString('en-IN'))}</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi">
      <div class="kpi-label">Live Birds</div>
      <div class="kpi-val">${esc(fmtNum(kpis?.liveBirds ?? 0))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Trays (30 eggs)</div>
      <div class="kpi-val">${esc(fmtNum(goodSplit.trays))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Loose Eggs</div>
      <div class="kpi-val">${esc(fmtNum(goodSplit.loose))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Damaged Eggs</div>
      <div class="kpi-val">${esc(fmtNum(brokenEggs))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Total Good Eggs</div>
      <div class="kpi-val">${esc(fmtNum(goodEggs))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Total Feed Used</div>
      <div class="kpi-val">${esc(fmtTons(kpis?.totalFeedKg ?? 0))} tons</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Egg Revenue / Feed Cost</div>
      <div class="kpi-val" style="font-size:12px;">${esc(fmtRupees(totalRev))} / ${esc(fmtRupees(totalFeedCost))}</div>
    </div>
    <div class="kpi ${totalProfit >= 0 ? 'profit' : 'loss'}">
      <div class="kpi-label">Net Profit</div>
      <div class="kpi-val ${totalProfit >= 0 ? 'pos' : 'neg'}">${esc(fmtRupees(totalProfit))}</div>
    </div>
  </div>

  <div class="section">
    <h2>Daily Rates &amp; Profit Summary</h2>
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th class="num">Trays</th>
          <th class="num">Loose Eggs</th>
          <th class="num">Damaged Eggs</th>
          <th class="num">Total Good Eggs</th>
          <th class="num">Feed (tons)</th>
          <th class="num">₹ / Egg</th>
          <th class="num">₹ / Tray</th>
          <th class="num">Egg Revenue</th>
          <th class="num">Feed Cost</th>
          <th class="num">Daily Profit</th>
        </tr>
      </thead>
      <tbody>
        ${rateRows.length === 0
          ? '<tr><td colspan="11" style="text-align:center;color:#64748b;">No daily records in this period.</td></tr>'
          : rateRows
              .map((r) => {
                const sp = splitEggsToTrays(r.eggs_good);
                return `<tr>
                  <td>${esc(formatShortDate(r.date))}</td>
                  <td class="num">${esc(fmtNum(sp.trays))}</td>
                  <td class="num">${esc(sp.loose)}</td>
                  <td class="num">${esc(fmtNum(r.eggs_broken))}</td>
                  <td class="num"><strong>${esc(fmtNum(r.eggs_good))}</strong></td>
                  <td class="num">${esc(fmtTons(r.feed_kg))}</td>
                  <td class="num">${esc(fmtRupees(r.effective_egg_rate / 30, 2))}</td>
                  <td class="num">${esc(fmtRupees(r.effective_egg_rate, 0))}</td>
                  <td class="num">${esc(fmtRupees(r.egg_revenue))}</td>
                  <td class="num">${esc(fmtRupees(r.feed_cost))}</td>
                  <td class="num ${r.daily_profit >= 0 ? 'pos' : 'neg'}">${esc(fmtRupees(r.daily_profit))}</td>
                </tr>`;
              })
              .join('')}
      </tbody>
    </table>
  </div>

  ${compFarms.length > 1 ? `
  <div class="section">
    <h2>Farm-by-Farm Comparison</h2>
    <table>
      <thead>
        <tr>
          <th>Farm</th>
          <th class="num">Sheds</th>
          <th class="num">Live Birds</th>
          <th class="num">Trays</th>
          <th class="num">Loose Eggs</th>
          <th class="num">Damaged Eggs</th>
          <th class="num">Total Good Eggs</th>
          <th class="num">Feed (tons)</th>
          <th class="num">Revenue</th>
          <th class="num">Feed Cost</th>
          <th class="num">Net Profit</th>
        </tr>
      </thead>
      <tbody>
        ${compFarms
          .map((f) => {
            const good = Math.round(f.eggs_trays * 30);
            const sp = splitEggsToTrays(good);
            return `<tr>
              <td><strong>${esc(f.name)}</strong> (${esc(f.code)})</td>
              <td class="num">${esc(f.shed_count)}</td>
              <td class="num">${esc(fmtNum(f.live_birds))}</td>
              <td class="num">${esc(fmtNum(sp.trays))}</td>
              <td class="num">${esc(sp.loose)}</td>
              <td class="num">${esc(fmtNum(f.damage_eggs))}</td>
              <td class="num"><strong>${esc(fmtNum(good))}</strong></td>
              <td class="num">${esc(fmtTons(f.feed_kg))}</td>
              <td class="num">${esc(fmtRupees(f.egg_revenue))}</td>
              <td class="num">${esc(fmtRupees(f.feed_cost))}</td>
              <td class="num ${f.net_profit >= 0 ? 'pos' : 'neg'}">${esc(fmtRupees(f.net_profit))}</td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>
  </div>` : ''}

  <div class="section">
    <h2>Shed Performance Summary</h2>
    <table>
      <thead>
        <tr>
          <th>Shed</th>
          <th class="num">Live Birds</th>
          <th class="num">Days</th>
          <th class="num">Trays</th>
          <th class="num">Loose Eggs</th>
          <th class="num">Damaged Eggs</th>
          <th class="num">Total Good Eggs</th>
          <th class="num">Lay %</th>
          <th class="num">Feed (tons)</th>
          <th class="num">Mortality</th>
        </tr>
      </thead>
      <tbody>
        ${compSheds
          .map((s) => {
            const sp = splitEggsToTrays(s.eggs_good);
            return `<tr>
              <td><strong>${esc(s.name)}</strong> (${esc(s.code)})</td>
              <td class="num">${esc(fmtNum(s.live_birds))}</td>
              <td class="num">${esc(s.days_logged)}</td>
              <td class="num">${esc(fmtNum(sp.trays))}</td>
              <td class="num">${esc(sp.loose)}</td>
              <td class="num">${esc(fmtNum(s.eggs_broken))}</td>
              <td class="num"><strong>${esc(fmtNum(s.eggs_good))}</strong></td>
              <td class="num">${esc(fmtNum(s.lay_rate_pct, 1))}%</td>
              <td class="num">${esc(fmtTons(s.feed_kg))}</td>
              <td class="num">${esc(fmtNum(s.mortality))}</td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>
  </div>

  ${filteredTxns.length > 0 ? `
  <div class="section">
    <h2>Feed Inventory Deliveries (${esc(formatShortDate(from))} – ${esc(formatShortDate(to))})</h2>
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Farm</th>
          <th>Feed Item</th>
          <th class="num">Quantity (tons)</th>
          <th>Supplier / Vehicle</th>
          <th>Notes</th>
        </tr>
      </thead>
      <tbody>
        ${filteredTxns
          .map(
            (tx) => `<tr>
              <td>${esc(formatShortDate(tx.txn_date))}</td>
              <td>${esc(tx.farm_name || '—')}</td>
              <td>${esc(tx.item_name || tx.feed_type)}</td>
              <td class="num">${esc(fmtTons(tx.quantity_kg))}</td>
              <td>${esc(tx.supplier || '—')}</td>
              <td>${esc(tx.notes || '—')}</td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table>
  </div>` : ''}

  <div>
    <h2>Detailed Daily Shed Logs</h2>
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Shed</th>
          <th class="num">Trays</th>
          <th class="num">Loose Eggs</th>
          <th class="num">Damaged Eggs</th>
          <th class="num">Total Good Eggs</th>
          <th class="num">Feed (tons)</th>
          <th>Feed Ingredients</th>
          <th class="num">Mortality</th>
        </tr>
      </thead>
      <tbody>
        ${sortedLogs.length === 0
          ? '<tr><td colspan="9" style="text-align:center;color:#64748b;">No logs in this period.</td></tr>'
          : sortedLogs
              .map((l) => {
                const sp = splitEggsToTrays(l.eggs_good);
                const ing = (l.feeds || []).map((f) => `${f.item_name}: ${fmtTons(f.quantity_kg)} t`).join(', ') || l.feed_type;
                return `<tr>
                  <td>${esc(formatShortDate(l.log_date))}</td>
                  <td>${esc(l.shed_name)} (${esc(l.shed_code)})</td>
                  <td class="num">${esc(fmtNum(sp.trays))}</td>
                  <td class="num">${esc(sp.loose)}</td>
                  <td class="num">${esc(fmtNum(l.eggs_broken))}</td>
                  <td class="num"><strong>${esc(fmtNum(l.eggs_good))}</strong></td>
                  <td class="num">${esc(fmtTons(l.feed_kg))}</td>
                  <td>${esc(ing)}</td>
                  <td class="num">${esc(fmtNum(l.mortality))}</td>
                </tr>`;
              })
              .join('')}
      </tbody>
    </table>
  </div>

  <div class="footer">
    <span>Beyond AgriTech — Poultry Farm Management</span>
    <span>1 Tray = 30 Eggs &nbsp;|&nbsp; 1 Ton = 1,000 kg</span>
  </div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=1100,height=780');
  if (!win) {
    // Fallback: print via hidden iframe if popup blocked
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) return;
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 2000);
    }, 350);
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    win.focus();
    win.print();
  }, 350);
}
