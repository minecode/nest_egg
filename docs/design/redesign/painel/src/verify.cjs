// Verifies painel.html: no page scroll on main pages at every viewport of the matrix, nothing clipped inside cards,
// no unjustified internal scroll regions, and no console errors. Detail pages are exempt (owner, 2026-12-16).
// Usage: node verify.cjs [--shots]
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../../../../../e2e/node_modules/playwright'));
const FILE = 'file://' + path.resolve(__dirname, '..', 'painel.html');
const VPS = [[1280,650],[1366,657],[1536,730],[1440,790],[1920,960],[2560,1300]];
const MAIN = ['dashboard/geral','dashboard/ano','despesas/tabela','despesas/analise','receitas/resumo','receitas/vencimentos','receitas/outras','receitas/irs','contas/saldos','contas/movimentos','contas/saidas','planear/objetivos','planear/simular','planear/autonomia',
  'definicoes/categorias','definicoes/aparencia','definicoes/pessoas','definicoes/ficheiro','definicoes/projecao'];
const DETAIL = ['dashboard/patrimonio','dashboard/ano/comparar','despesas/analise/categorias','extrato'];
const STATES = [['ok','light'],['ext','dark'],['lim','light']];
const HDRS = ((process.argv.find(a=>a.startsWith('--hdr='))||'--hdr=H').slice(6)).split(',');
(async () => {
  const shots = process.argv.includes('--shots');
  const browser = await chromium.launch();
  let fails = 0, checks = 0; const SLOTS = {};
  for (const hdr of HDRS) for (const [w,h] of VPS) for (const [storage,theme] of STATES) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type()==='error') errors.push(m.text()); });
    for (const r of MAIN.concat(DETAIL)) {
      // only the full state runs every route; the other states run the ones they change (banner, pagebar)
      if (storage !== 'ok' && !['dashboard/geral','despesas/tabela','receitas/resumo','extrato'].includes(r)) continue;
      await page.goto(`${FILE}?app&theme=${theme}&storage=${storage}&hdr=${hdr}#${r}`);
      await page.waitForTimeout(80);
      const res = await page.evaluate(() => {
        const de = document.documentElement; const out = { vScroll: de.scrollHeight - de.clientHeight, hScroll: de.scrollWidth - de.clientWidth, clipped: [], internal: [] };
        document.querySelectorAll('.card, .cbody, .plist, .prows').forEach(el => { if (el.closest('.panel')) return; if (el.scrollHeight - el.clientHeight > 1 || el.scrollWidth - el.clientWidth > 1) out.clipped.push((el.className + ' ' + (el.closest('.card')?.querySelector('h2,.klabel')?.textContent || '')).slice(0, 90) + ` [${el.scrollHeight}>${el.clientHeight} / ${el.scrollWidth}>${el.clientWidth}]`); });
        document.querySelectorAll('main *').forEach(el => { const s = getComputedStyle(el); if (/(auto|scroll)/.test(s.overflowY + s.overflowX) && (el.scrollHeight > el.clientHeight + 1)) out.internal.push(el.className); });
        const kids = [...document.querySelectorAll('.pagebar .pb-left > *, .pagebar .pb-tools > *, .pagebar .pb-mid > *, .pagebar .pb-right > *')].map(e=>[(e.dataset.slot||e.className||e.tagName), e.getBoundingClientRect()]);
        out.overlap = []; for (let i=0;i<kids.length;i++) for (let j=i+1;j<kids.length;j++){ const [na,a]=kids[i],[nb,b]=kids[j]; if (a.width&&b.width&&a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1&&!(a.left>=b.left&&a.right<=b.right)&&!(b.left>=a.left&&b.right<=a.right)) out.overlap.push(na+' x '+nb); }
        document.querySelectorAll('.pagebar .subnav, .pagebar .pb-left, .pagebar .pb-tools').forEach(el => { if (el.scrollWidth - el.clientWidth > 1) out.overlap.push(`${el.className} overflows its slot by ${el.scrollWidth - el.clientWidth}px`); });
        const pb = document.querySelector('.pagebar'); out.pagebar = pb ? pb.scrollWidth - pb.clientWidth : 0;
        const tb = document.querySelector('.topbar'); out.topbar = tb ? tb.scrollWidth - tb.clientWidth : 0;
        // fixed slots: box of every header control, every section tab and the top bar items
        const box = el => { const b = el.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(v => Math.round(v*2)/2).join(','); };
        out.slots = {};
        // persistent controls: one box everywhere. Of the title and the back link only the start is fixed (their text varies;
        // within a page the title is the same, so the section tabs keep their place, checked by tab:*)
        document.querySelectorAll('.pagebar [data-slot]').forEach(el => { out.slots['slot:'+el.dataset.slot] = ['back','title'].includes(el.dataset.slot) ? box(el).split(',').slice(0,2).join(',') : box(el); });
        // page controls that come and go: never a gap between neighbours, and within a page each keeps one box (tool:*)
        out.group = [];
        for (const g of document.querySelectorAll('.pagebar [data-group], .pagebar .pb-right')) { const bs = [...g.children].filter(e => !e.classList.contains('sr-only')).map(e => e.getBoundingClientRect());
          for (let i = 1; i < bs.length; i++) { const gap = bs[i].left - bs[i-1].right; if (gap > 16.5) out.group.push(`${g.dataset.group||g.className}: gap of ${Math.round(gap)}px between items ${i-1} and ${i}`); } }
        const pageOf = location.hash.slice(1).split('/')[0];
        // H: the year is centred on the header (so it has one place everywhere); the top bar items never overlap
        const yb = document.querySelector('.pagebar.hH [data-slot=year]');
        if (yb) { const a = yb.getBoundingClientRect(), p = document.querySelector('.pagebar').getBoundingClientRect(); if (Math.abs((a.left+a.right)/2 - (p.left+p.right)/2) > 1) out.group.push('year not centred'); }
        const tk = [...document.querySelectorAll('.topbar > :not(.sr-only):not(#ind-help), .topbar .tb-act > *')].map(e => [e.className, e.getBoundingClientRect()]);
        for (let i=0;i<tk.length;i++) for (let j=i+1;j<tk.length;j++){ const [na,a]=tk[i],[nb,b]=tk[j]; if (a.width&&b.width&&a.left<b.right-1&&b.left<a.right-1&&!(a.left>=b.left&&a.right<=b.right)&&!(b.left>=a.left&&b.right<=a.right)) out.overlap.push('topbar: '+na+' x '+nb); }
        document.querySelectorAll('.pagebar [data-tool]').forEach(el => { out.slots[`tool:${pageOf}:${el.dataset.tool}`] = box(el); });
        document.querySelectorAll('.pagebar *').forEach(el => { if (el.closest('button, a')) return; const st = getComputedStyle(el); if ((st.visibility === 'hidden' || st.opacity === '0') && el.getBoundingClientRect().width > 0) out.group.push('hidden placeholder: ' + (el.className || el.tagName)); });
        document.querySelectorAll('.pagebar [data-tab]').forEach(el => { out.slots['tab:'+el.dataset.tab] = box(el); });
        document.querySelectorAll('.topbar .nav a, .topbar .brand, .topbar .gear, .topbar .indicator, .topbar [data-bar]').forEach((el,i) => { out.slots['top:'+(el.getAttribute('href')||el.className)] = box(el); });
        return out;
      });
      for (const [k,v] of Object.entries(res.slots)) { const key = `${hdr} ${w}x${h} ${storage}`; ((SLOTS[key] ??= {})[k] ??= {}); (SLOTS[key][k][v] ??= []).push(r); }
      checks++;
      const isDetail = DETAIL.includes(r);
      const bad = [];
      if (!isDetail && res.vScroll > 0) bad.push(`page scrolls vertically by ${res.vScroll}px`);
      if (res.hScroll > 0) bad.push(`page scrolls horizontally by ${res.hScroll}px`);
      if (!isDetail && res.clipped.length) bad.push('clipped: ' + res.clipped.join(' | '));
      if (res.internal.length) bad.push('internal scroll: ' + res.internal.join(','));
      if (res.overlap.length) bad.push('pagebar overlap: ' + res.overlap.join(', '));
      if (res.group.length) bad.push('header: ' + res.group.join(', '));
      if (res.pagebar > 0) bad.push(`pagebar overflows by ${res.pagebar}px`);
      if (res.topbar > 0) bad.push(`topbar overflows by ${res.topbar}px`);
      if (bad.length) { fails++; console.log(`FAIL hdr ${hdr} ${w}x${h} ${storage}/${theme} #${r}\n   ` + bad.join('\n   ')); }
      if (shots && storage === 'ok' && (w===1280 || w===1920)) await page.screenshot({ path: path.resolve(__dirname, '..', 'shots', `${hdr==='A'?'':'hdr'+hdr+'-'}${r.replace(/\//g,'-')}-${w}x${h}-${theme}.png`) });
    }
    if (errors.length) { fails++; console.log(`JS ERRORS ${w}x${h}: ${[...new Set(errors)].join(' | ')}`); }
    await page.close();
  }
  // persistent controls never move between pages or sections (decisions 22-23): one box per viewport and state
  let slotChecks = 0;
  for (const [key, slots] of Object.entries(SLOTS)) for (const [k, boxes] of Object.entries(slots)) {
    slotChecks++;
    if (Object.keys(boxes).length > 1) { fails++; console.log(`MOVES ${key} ${k}: ` + Object.entries(boxes).map(([b,rs]) => `[${b}] on ${rs.length} (${rs.slice(0,3).join(', ')}${rs.length>3?'…':''})`).join(' vs ')); }
  }
  console.log(`fixed slots: ${slotChecks} slot × viewport × state checks`);
  // H: with nothing to classify the count goes, and nothing else in the top bar moves (1280, 1024, 768)
  { const pg = await browser.newPage(); let moved = 0;
    for (const [w,h] of [[768,700],[900,700],[1024,700],[1100,700],[1280,650],[1366,657],[1440,790],[1536,730],[1700,900],[1920,960],[2400,1200],[2560,1300]]) { await pg.setViewportSize({width:w,height:h});
      const boxes = async (q) => { await pg.goto(`${FILE}?app&hdr=H${q}#despesas/tabela`); await pg.waitForTimeout(80);
        return pg.evaluate(() => Object.fromEntries([...document.querySelectorAll('.topbar .brand, .topbar .nav a, .topbar [data-bar=import], .topbar .indicator, .topbar .gear')].map(e => { const b = e.getBoundingClientRect(); return [e.getAttribute('href')||e.className, [b.left,b.width].map(Math.round).join(',')]; }))); };
      const a = await boxes(''), b = await boxes('&unsorted=0');
      const of = await pg.evaluate(() => { const t = document.querySelector('.topbar'); return t.scrollWidth - t.clientWidth; });
      const nc = await pg.evaluate(() => { const n = document.querySelector('.topbar .nav').getBoundingClientRect(), t = document.querySelector('.topbar').getBoundingClientRect(); return Math.round((n.left+n.right)/2 - (t.left+t.right)/2); });
      if (Math.abs(nc) > 1) { moved++; console.log(`nav not centred on the bar at ${w}: off by ${nc}px`); }
      const ov = await pg.evaluate(() => { const k = [...document.querySelectorAll('.topbar .brand, .topbar .nav, .topbar .tseg, .topbar .indicator, .topbar .gear')].map(e => [e.className, e.getBoundingClientRect()]); const out=[]; for (let i=0;i<k.length;i++) for (let j=i+1;j<k.length;j++){ const [na,a]=k[i],[nb,b]=k[j]; if (a.width&&b.width&&a.left<b.right-1&&b.left<a.right-1) out.push(na+' x '+nb); } const g = document.querySelector('.tb-right').getBoundingClientRect(), n = document.querySelector('.topbar .nav').getBoundingClientRect(); if (g.left < n.right + 8) out.push('right group closer than 8px to the pages'); return out; });
      if (ov.length) { moved++; console.log(`top bar overlap at ${w}: ${ov.join(', ')}`); }
      for (const k of Object.keys(a)) if (a[k] !== b[k]) { moved++; console.log(`MOVES top bar ${w}: ${k} ${a[k]} -> ${b[k]} when the count goes`); }
      if (of > 0) { moved++; console.log(`top bar overflows at ${w} by ${of}px`); } }
    console.log(`H top bar (pages centred; count 37 vs 0): ${moved ? moved + ' problems' : 'pages centred, nothing moves when the count goes, no overlap, 768–2560'}`); if (moved) fails += moved; await pg.close(); }
  // H below the guarantee (fallback): the header must not overlap at 1100, 1024 and 768
  { const pg = await browser.newPage(); let bad = 0;
    for (const [w,h] of [[1100,700],[1024,700],[768,700]]) for (const r of ['dashboard/geral','despesas/tabela','receitas/resumo','receitas/irs','contas/saldos','extrato']) {
      await pg.setViewportSize({width:w,height:h}); await pg.goto(`${FILE}?app&hdr=H#${r}`); await pg.waitForTimeout(60);
      const o = await pg.evaluate(() => { const k = [...document.querySelectorAll('.pagebar .pb-left, .pagebar .pb-mid > *, .pagebar .pb-right > *')].map(e => [e.className, e.getBoundingClientRect()]); const out = [];
        for (let i=0;i<k.length;i++) for (let j=i+1;j<k.length;j++){ const [na,a]=k[i],[nb,b]=k[j]; if (a.width&&b.width&&a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1) out.push(na+' x '+nb); }
        return { out, h: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
      if (o.out.length || o.h > 0) { bad++; console.log(`H fallback ${w} #${r}: ${o.out.join(', ')} ${o.h>0?'hscroll '+o.h:''}`); } }
    console.log(`H header below 1280: ${bad ? bad + ' problems' : 'no overlap, no horizontal scroll at 1100, 1024, 768'}`); fails += bad; await pg.close(); }
  // panel: opens, scroll allowed inside, Esc closes and focus returns to the origin
  const page = await browser.newPage({ viewport: { width: 1280, height: 650 } });
  await page.goto(`${FILE}?app#dashboard/geral`); await page.waitForTimeout(80);
  await page.click('[data-act="panel-month"]');
  const opened = await page.evaluate(() => !!document.querySelector('.panel') && document.activeElement.closest('.panel') !== null && document.documentElement.scrollHeight <= document.documentElement.clientHeight);
  await page.keyboard.press('Escape');
  const back = await page.evaluate(() => !document.querySelector('.panel') && document.activeElement.dataset.act === 'panel-month');
  console.log(`panel open+focus: ${opened} · Esc closes and focus returns: ${back}`); if (!opened || !back) fails++;
  // detail page: own URL, Back returns
  await page.click('a[href="#dashboard/patrimonio"]'); await page.waitForTimeout(80);
  const det = await page.evaluate(() => location.hash === '#dashboard/patrimonio' && document.documentElement.scrollHeight > document.documentElement.clientHeight);
  await page.goBack(); await page.waitForTimeout(80);
  const back2 = await page.evaluate(() => location.hash === '#dashboard/geral');
  console.log(`detail page has own URL and scrolls: ${det} · browser Back returns: ${back2}`); if (!det || !back2) fails++;
  // fallback below the guarantee: may scroll vertically, never horizontally
  await page.setViewportSize({ width: 1100, height: 560 }); await page.goto(`${FILE}?app#dashboard/geral`); await page.waitForTimeout(80);
  const fb = await page.evaluate(() => ({ h: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
  console.log(`fallback 1100x560: horizontal overflow ${fb.h}px`); if (fb.h > 0) fails++;
  await browser.close();
  console.log(`\n${checks} page checks, ${fails} failures`);
  process.exit(fails ? 1 : 0);
})();
