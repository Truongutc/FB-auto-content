const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const SITE_URL = 'https://aic-pro-fa.vercel.app/vimo.html#tab=us';
// Same sticky top nav as the Vietnam tab (see scrapeVimo.js).
const STICKY_HEADER_OFFSET = 100;
// The "Kinh tế Mỹ" tab is split into these numbered cards, each with its own
// "📷 Copy ảnh mục này" button on the site — one Facebook photo per card.
const SECTION_COUNT = 7;

async function screenshotSection(page, sectionId, outPath) {
  const handle = await page.$(`#${sectionId}`);
  if (!handle) throw new Error(`Không tìm thấy mục #${sectionId}`);
  await handle.evaluate((el, offset) => {
    el.scrollIntoView({ block: 'start' });
    window.scrollBy(0, -offset);
  }, STICKY_HEADER_OFFSET);
  await page.waitForTimeout(800);
  // Sections run taller than the viewport, so clip a fullPage shot using
  // document (not viewport) coordinates.
  const box = await handle.evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height };
  });
  if (!box) throw new Error(`Mục #${sectionId} đang bị ẩn (tab Mỹ chưa mở?)`);
  const padding = 12;
  await page.screenshot({
    path: outPath,
    clip: {
      x: Math.max(0, box.x - padding),
      y: Math.max(0, box.y - padding),
      width: box.width + padding * 2,
      height: box.height + padding * 2,
    },
    fullPage: true,
  });
}

// Pulls only the written analysis out of every section: card titles, the
// overall conclusion, the A/B/C question tiles, every "● status — reasoning"
// verdict (under its sub-heading), the warning/summary lists and the "Hiện: …"
// readouts. Tables, charts, number-only KPI tiles and methodology/source notes
// are left to the screenshots.
async function extractAnalysisText(page) {
  return page.evaluate((count) => {
    const clean = (s) => s.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ' ').trim();
    const blocks = [];

    for (let i = 1; i <= count; i++) {
      const section = document.getElementById(`us-report-section-${i}`);
      if (!section) continue;
      const lines = [];
      // Headings are only emitted once something is written under them, so a
      // chart/table-only card or sub-section adds no empty title to the post.
      let pendingTitle = null;
      let pendingSub = null;
      const push = (text) => {
        if (!text) return;
        if (pendingTitle) {
          lines.push(`━━━━━━━━━━\n${pendingTitle}`);
          pendingTitle = null;
        }
        if (pendingSub) {
          lines.push(`\n▸ ${pendingSub}`);
          pendingSub = null;
        }
        lines.push(text);
      };

      const walk = (el) => {
        for (const c of el.children) {
          const tag = c.tagName;
          if (['TABLE', 'CANVAS', 'BUTTON', 'SCRIPT', 'STYLE', 'svg'].includes(tag)) continue;
          if (c.classList.contains('monitoring-table-scroll') || c.classList.contains('ind-chart')) continue;
          const text = clean(c.innerText || '');

          if (tag === 'H3') {
            pendingTitle = text.toUpperCase();
          } else if (tag === 'H4') {
            pendingSub = text;
          } else if (c.classList.contains('us-kpi-tile')) {
            if (c.querySelector('.us-kpi-value')) continue;
            const label = c.querySelector('.us-kpi-label');
            const labelText = label ? clean(label.innerText) : '';
            push(`• ${labelText}\n${clean(text.slice(labelText.length))}`);
          } else if (tag === 'UL' || tag === 'OL') {
            push(Array.from(c.querySelectorAll('li')).map((li) => `• ${clean(li.innerText)}`).join('\n'));
          } else if (
            c.firstElementChild &&
            c.firstElementChild.tagName === 'SPAN' &&
            c.firstElementChild.innerText.trim().startsWith('●')
          ) {
            const status = clean(c.firstElementChild.innerText);
            push(`${status}\n${clean(text.slice(c.firstElementChild.innerText.trim().length))}`);
          } else if (tag === 'P') {
            if (text.startsWith('⚠ Cần chú ý') || text.startsWith('Hiện:')) push(text);
          } else if (c.children.length === 0) {
            if (text) push(text);
          } else {
            walk(c);
          }
        }
      };
      walk(section);
      if (lines.length) blocks.push(lines.join('\n'));
    }
    return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  }, SECTION_COUNT);
}

async function scrapeVimoUS(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 2000 } });
    await page.goto(SITE_URL, { waitUntil: 'networkidle' });
    // The #tab=us hash should open the tab on load; click it too in case it didn't.
    await page.click('button[data-tab-btn="us"]');
    await page.waitForSelector('#us-report-section-1', { state: 'visible', timeout: 30000 });
    await page.waitForTimeout(3000);

    // Keep the site's own "Copy ảnh" buttons out of the photos.
    await page.addStyleTag({ content: '.vn-report-no-capture { visibility: hidden !important; }' });

    const images = [];
    for (let i = 1; i <= SECTION_COUNT; i++) {
      const outPath = path.join(outDir, `vimo_us_${i}.png`);
      await screenshotSection(page, `us-report-section-${i}`, outPath);
      images.push(outPath);
    }

    const reportText = await extractAnalysisText(page);
    if (reportText.length < 500) {
      throw new Error(`Nội dung phân tích quá ngắn (${reportText.length} ký tự) — có thể trang đã đổi cấu trúc`);
    }

    await page.close();
    return { images, reportText };
  } finally {
    await browser.close();
  }
}

module.exports = { scrapeVimoUS };
