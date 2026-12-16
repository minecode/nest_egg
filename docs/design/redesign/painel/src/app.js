"use strict";
/* Maqueta DW-11 (#187) v2. Dados sintéticos com a forma de backend/tests/fixture_workbook.py / make_demo. Sem rede. */
const Q = new URLSearchParams(location.search);
const IS_APP = Q.has('app');
const ICON = {
  docIn:'M14 3H6v18h12V7zM14 3v4h4M12 9v7M9 13l3 3 3-3',
  chevD:'M6 9l6 6 6-6',
  tray:'M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5',
  dashboard:'M4 13h6V4H4zm10 7h6v-9h-6zM4 20h6v-4H4zm10-11h6V4h-6z',
  planear:'M5 21V4m0 0h11l-2 3.5 2 3.5H5M9 21c2-3 6-2 8-5',
  receitas:'M12 19V5m0 0-6 6m6-6 6 6', despesas:'M12 5v14m0 0 6-6m-6 6-6-6',
  contas:'M3 10h18M5 10V18m4.67-8v8m4.66-8v8M19 10v8M3 21h18M12 3l9 5H3z',
  definicoes:'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z',
  undo:'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11', refresh:'M20 11a8 8 0 0 0-14.9-3M4 4v4h4m-4 5a8 8 0 0 0 14.9 3M20 20v-4h-4',
  plus:'M12 5v14M5 12h14', close:'M18 6 6 18M6 6l12 12', check:'m5 12 5 5L20 7', warning:'M12 4 2.5 20h19zm0 6v4m0 3h.01',
  table:'M5.5 5h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3.5 10h17M3.5 14.5h17M10 5v14',
  chart:'M4 20V10m6 10V4m6 16v-7m4 7H3', chevL:'m15 6-6 6 6 6', chevR:'m9 6 6 6-6 6', doc:'M7 3h7l5 5v13H7zM14 3v5h5',
  up:'M12 19V5m0 0-6 6m6-6 6 6', down:'M12 5v14m0 0 6-6m-6 6-6-6', eq:'M5 9h14M5 15h14', clock:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4l3 2',
  panel:'M4 5h16v14H4zM14 5v14', page:'M14 4h6v6M20 4l-8 8M18 14v6H4V6h6', more:'M5 12h.01M12 12h.01M19 12h.01', import:'M12 3v12m0 0-4-4m4 4 4-4M4 15v5h16v-5'
};
const ic = (n, cls='i') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;

/* ============================ DATA (synthetic) ============================ */
const nf = new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR',useGrouping:'always'});
const nf0 = new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR',useGrouping:'always',maximumFractionDigits:0,minimumFractionDigits:0});
const fix = s => s.replace(/-/g,'−').replace(/ /g,' ');
const eur = v => fix(nf.format(v)), eur0 = v => fix(nf0.format(v));
const sgn = (v,f=eur) => (v>0?'+':v<0?'−':'') + f(Math.abs(v));
const pct = v => (v*100).toFixed(1).replace('.',',')+'%';
const dec1 = v => v.toFixed(1).replace('.',',');
const short = v => Math.abs(v)>=1000 ? fix((v/1000).toFixed(Math.abs(v)>=100000?0:1).replace('.',','))+' mil €' : eur0(v);
const MS = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const ML = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
let seed = 7; const rnd = () => (seed = (seed*16807)%2147483647, (seed-1)/2147483646);
const TODAY = {y:2026, m:12, d:16, days:31};
const DATA_UNTIL = 12; // last day with registered expenses (completeness, not read time)
const FIXED = new Set(['Renda','Escola','Ginásio','Subscrições','Internet e telemóvel']);
const GROUPS = [
  ['Casa',[['Renda',650,0],['Supermercados',420,.12],['Água/Luz/Gás',115,.18],['Internet e telemóvel',48,.03]]],
  ['Transportes',[['Combustível',95,.25],['Manutenção do carro',30,.9],['Transportes públicos',40,.1]]],
  ['Saúde e bem-estar',[['Hospital/Dentista',50,.8],['Farmácia',28,.4],['Ginásio',50,0]]],
  ['Lazer',[['Restauração',90,.35],['Cultura e saídas',25,.6],['Subscrições',22,.05]]],
  ['Educação',[['Escola',120,0],['Livros e material',15,.9]]],
  ['Outros',[['Prendas',40,.9],['Diversos',35,.5]]],
];
const CATS = []; GROUPS.forEach(([g,cs])=>cs.forEach(([n,avg,vol])=>CATS.push({g,n,avg,vol,m:{}})));
for (const c of CATS) for (const y of [2025,2026]) for (let m=1;m<=12;m++){
  let v = c.avg*(1+(rnd()-.5)*2*c.vol)*(y===2026?1.03:1);
  if (c.n==='Prendas' && m===12) v*=2.2; if (c.n==='Restauração' && m===8) v*=1.8;
  if (c.n==='Água/Luz/Gás' && (m<=2||m===12)) v*=1.35; if (c.n==='Supermercados'&&y===2026&&m>=10) v*=1.18;
  if (c.n==='Restauração'&&y===2026&&m===12) v*=1.6; if (c.n==='Combustível'&&y===2026&&m>=10) v*=.7;
  if (y===2026 && m===12 && !FIXED.has(c.n)) v *= DATA_UNTIL/TODAY.days;
  c.m[`${y}-${m}`] = Math.round(v*100)/100;
}
const EXTRA = [['Férias de verão',8,1850],['Sofá novo',3,780],['Seguro anual do carro',5,410],['Óculos',10,265]];
const val = (c,y,m) => c.m[`${y}-${m}`] || 0;
const shiftYM = (y,m,d) => { const t=y*12+(m-1)+d; return [Math.floor(t/12), t%12+1]; };
const monthTotal = (y,m) => CATS.reduce((s,c)=>s+val(c,y,m),0);
const yearTotal = y => [...Array(12)].reduce((s,_,i)=>s+monthTotal(y,i+1),0);
const avg12c = c => { let s=0; for(let i=1;i<=12;i++){ const [y,m]=shiftYM(2026,12,-i); s+=val(c,y,m);} return s/12; };
const AVG = (() => { let s=0; for(let i=1;i<=12;i++){ const [y,m]=shiftYM(2026,12,-i); s+=monthTotal(y,m);} return s/12; })();
// «habitual até hoje»: fixed costs count whole, the rest in proportion to the days with data
const habitualToDate = CATS.reduce((s,c)=>s+(FIXED.has(c.n)?avg12c(c):avg12c(c)*DATA_UNTIL/TODAY.days),0);
const catToDate = c => FIXED.has(c.n)?avg12c(c):avg12c(c)*DATA_UNTIL/TODAY.days;
const PEOPLE = [{n:'Ana',ini:'A',net:1812,gross:2550,day:'1 dez'},{n:'Bruno',ini:'B',net:1415,gross:1910,day:'por volta de 23 dez'}];
const incomeOf = (p,m,y=2026) => Math.round(p.net*(y===2025?.97:1)*(m===6||m===11?2:1)*100)/100;
const OTHER = [['Reembolso do IRS','12 ago',8,612.40,'Reembolsos'],['Venda de bicicleta','20 abr',4,180,'Vendas'],['Juros do depósito','31 mar',3,42.15,'Juros'],['Juros do depósito','30 jun',6,44.80,'Juros'],['Juros do depósito','30 set',9,46.10,'Juros'],['Juros do depósito','10 dez',12,47.30,'Juros'],['Prenda de anos','14 fev',2,100,'Outras'],['Explicações','28 out',10,240,'Trabalho extra'],['Explicações','27 nov',11,240,'Trabalho extra']];
const otherIn = m => OTHER.filter(o=>o[2]===m).reduce((s,o)=>s+o[3],0);
const incomeMonth = (m,y=2026) => PEOPLE.reduce((s,p)=>s+incomeOf(p,m,y),0) + (y===2026?otherIn(m):0);
const ACCS = [
  {n:'Conta à ordem',t:'À ordem',h:['A','B'],s:6420.55,d:410.2,iban:'2381',bank:'Banco A'},
  {n:'Conta da Ana',t:'À ordem',h:['A'],s:1880.10,d:-220.4,iban:'0457',bank:'Banco B'},
  {n:'Conta do Bruno',t:'À ordem',h:['B'],s:1235.00,d:95.0,iban:'7712',bank:'Banco A'},
  {n:'Depósito a prazo',t:'Poupança',h:['A','B'],s:24500,d:4500,iban:'2381',bank:'Banco A'},
  {n:'Fundo de emergência',t:'Poupança',h:['A','B'],s:11000,d:3000,iban:'9020',bank:'Banco C'},
  {n:'PPR da Ana',t:'Investimento',h:['A'],s:9850.40,d:1840.2,iban:'',bank:'Seguradora'},
  {n:'PPR do Bruno',t:'Investimento',h:['B'],s:8460.75,d:1520.1,iban:'',bank:'Seguradora'},
  {n:'Fundo de índice',t:'Investimento',h:['A','B'],s:15146.05,d:3210.5,iban:'',bank:'Corretora'},
];
const sumT = t => ACCS.filter(a=>a.t===t).reduce((s,a)=>s+a.s,0);
const NW_NOW = ACCS.reduce((s,a)=>s+a.s,0);
// Disponível = the main account's «Disponível» column in the workbook (one value; decision 21)
const DISP = ACCS[0].s, DISP_PREV = DISP - 284.8;
const NW = []; { let v = 47800; for (let i=0;i<36;i++){ v += 820 + (rnd()-.4)*700 + (i%12===5||i%12===10?900:0) - (i%12===7?1500:0); NW.push(v);} const k = NW_NOW/NW[35]; for(let i=0;i<36;i++) NW[i]*=k; }
const NW_PROJ = []; { let v=NW_NOW; for(let i=0;i<12;i++){ v+=1050; NW_PROJ.push(v);} }
const GOALS = [
  {n:'Carro novo',goal:12000,have:5400,due:'dez 2027',months:12,pace:300},
  {n:'Fundo de emergência',goal:0,have:11000,due:'',months:0,pace:250},
  {n:'Férias de 2027',goal:3000,have:1150,due:'jul 2027',months:7,pace:280},
  {n:'Computador novo',goal:1400,have:900,due:'mar 2027',months:3,pace:200},
  {n:'Obras na cozinha',goal:8000,have:2100,due:'',months:0,pace:150},
];
const EF = 11000; GOALS.forEach(g=>{ if (!g.goal) g.goal = Math.round(AVG*6/100)*100; });
GOALS.forEach(g=>{ g.need = g.months? (g.goal-g.have)/g.months : 0; g.state = !g.months ? (g.have/g.goal>.9?'quase atingido':'sem prazo') : g.pace>=g.need ? 'a tempo' : 'atrasado'; });
// entries without description or category: expenses and incomes (?unsorted=0 shows the state with nothing to complete)
const UNNAMED_EXP = Q.has('unsorted') ? +Q.get('unsorted') : 30, UNNAMED_INC = Q.has('unsorted') ? 0 : 7, UNNAMED = UNNAMED_EXP + UNNAMED_INC;
// working label: the owner has still to choose the name (copywriter's proposal); keep it in this one constant
const UNSORTED_LABEL = 'Por completar';
const plural = (n, one, many) => `${n} ${n===1?one:many}`;
// «30 despesas e 7 receitas por completar em 2026»; a side that is 0 is left out
const unsortedText = (year=2026) => new Intl.ListFormat('pt-PT',{type:'conjunction'}).format([UNNAMED_EXP?plural(UNNAMED_EXP,'despesa','despesas'):'', UNNAMED_INC?plural(UNNAMED_INC,'receita','receitas'):''].filter(Boolean)) + ` ${UNSORTED_LABEL.toLowerCase()} em ${year}`;
const STORAGE = Q.get('storage') || 'ok';
const LIQ = DISP + sumT('Poupança');
const RUNWAY = LIQ/AVG;

/* computed facts used by the screens and by the test checklist */
const MONTH_SPENT = monthTotal(2026,12);
const PACE_DIFF = MONTH_SPENT - habitualToDate;
const PACE_STATE = Math.abs(PACE_DIFF) <= habitualToDate*.05 ? 'Dentro do habitual' : PACE_DIFF>0 ? 'Acima do habitual' : 'Abaixo do habitual';
const MONTH_IN_EXPECTED = incomeMonth(12), MONTH_IN_RECEIVED = PEOPLE[0].net + otherIn(12), MONTH_IN_PENDING = MONTH_IN_EXPECTED - MONTH_IN_RECEIVED;
const CHANGES = CATS.filter(c=>!FIXED.has(c.n)).map(c=>({c, d: val(c,2026,12)-catToDate(c)})).sort((a,b)=>b.d-a.d);
const UP1 = CHANGES[0];
const SAVE26 = (() => { let s=0; for (let m=1;m<=12;m++) s += incomeMonth(m) - (m===12 ? MONTH_SPENT/DATA_UNTIL*TODAY.days : monthTotal(2026,m)) - EXTRA.filter(e=>e[1]===m).reduce((t,e)=>t+e[2],0); return s; })();
const SAVE25 = (() => { let s=0; for (let m=1;m<=12;m++) s += incomeMonth(m,2025) - monthTotal(2025,m) - (m===7?1400:0); return s; })();
const INC26 = [...Array(12)].reduce((s,_,i)=>s+incomeMonth(i+1),0), INC25 = [...Array(12)].reduce((s,_,i)=>s+incomeMonth(i+1,2025),0);
const EXP26 = yearTotal(2026) - MONTH_SPENT + MONTH_SPENT/DATA_UNTIL*TODAY.days, EXP25 = yearTotal(2025);
const ANSWERS = {
  O1: eur0(DISP), O2: `${PACE_STATE} (${sgn(Math.round(PACE_DIFF),eur0)} face ao habitual até 12 dez)`, O3: `Não: faltam ${eur0(MONTH_IN_PENDING)} (vencimento do Bruno)`,
  O4: `Despesas registadas até 12 dez; lido às 14:05`, O5: GOALS.find(g=>g.state==='atrasado').n, O6: UP1.c.n,
};

/* ============================ ROUTES ============================ */
const PAGES = [
  ['dashboard','Visão geral',[['geral','Geral'],['ano','Ano']]],
  ['despesas','Despesas',[['tabela','Mês a mês'],['analise','Por categoria']]],
  ['receitas','Receitas',[['resumo','Resumo'],['vencimentos','Vencimentos'],['outras','Outras receitas'],['irs','IRS']]],
  ['contas','Contas',[['saldos','Saldos'],['movimentos','Movimentos'],['saidas','Saídas']]],
  ['planear','Planear',[['objetivos','Objetivos'],['simular','Simular'],['autonomia','Autonomia']]],
];
const SETTINGS = [['categorias','Categorias'],['contas','Contas e poupança'],['pessoas','Pessoas'],['vencimento','Vencimento'],['irs','Tabelas de IRS'],['projecao','Projeção'],['aparencia','Aparência'],['ficheiro','Ficheiro e cópias']];
// detail pages: own URL, browser Back works, the document may scroll
const DETAILS = {
  'dashboard/patrimonio': {title:'Evolução do património', parent:'dashboard/geral', parentLabel:'Visão geral'},
  'dashboard/ano/comparar': {title:'Comparar períodos', parent:'dashboard/ano', parentLabel:'Ano'},
  'despesas/analise/categorias': {title:'Todas as categorias', parent:'despesas/analise', parentLabel:'Por categoria'},
  'extrato': {title:'Importar extrato', parent:null, parentLabel:'Voltar'},
};
const YEARLY = {dashboard:['ano'], despesas:['tabela','analise'], receitas:['resumo','vencimentos','outras','irs'], contas:['saldos','movimentos','saidas']};
const ADD = {dashboard:'Adicionar', despesas:'Adicionar despesa', receitas:'Adicionar receita'};
// header (owner, 2026-12-16, decisions 22-23): persistent controls anchored to the edges never move; conditional
// ones sit in a centred group, so their absence leaves no gap between buttons.
const REDIRECT = {'dashboard/analise':'dashboard/ano','despesas/extrato':'extrato','contas':'contas/saldos','contas/liquidacoes':'contas/saidas','objetivos':'planear/objetivos'};
function parse(){
  let h = location.hash.slice(1) || 'dashboard/geral';
  if (REDIRECT[h]) { h = REDIRECT[h]; history.replaceState(null,'','#'+h); }
  if (DETAILS[h]) return {detail:h, p: h.split('/')[0]==='extrato'?'despesas':h.split('/')[0], s:''};
  let [p,s] = h.split('/');
  if (p==='definicoes') return {p, s: SETTINGS.some(x=>x[0]===s)?s:'categorias'};
  const pg = PAGES.find(x=>x[0]===p) || PAGES[0];
  return {p:pg[0], s:(pg[2].find(x=>x[0]===s)||pg[2][0])[0]};
}
let FROM = null; // where a detail page was opened from (for «Voltar»)
const UI = {}; const ui = (k,d) => (k in UI ? UI[k] : (UI[k]=d));


/* ============================ PAGE HEADER: three options for the owner (?hdr=A|B|C) ============================
   Rules for all three (decisions 22-23): persistent controls never move between pages or sections; conditional
   ones never leave a blank gap between buttons; no hidden placeholders. */
const HDR = ['H','A','B','C'].includes(Q.get('hdr')) ? Q.get('hdr') : 'H'; // H = owner's choice (2026-12-16); A/B/C kept for reference
const ALL_YEARLY = p => { const pg = PAGES.find(x=>x[0]===p); return !!pg && pg[2].every(([k])=>(YEARLY[p]||[]).includes(k)); };
function pagebar(r, o){
  const {det,title,yearly,lim,subs,add,arr,imp,back,backLabel} = o;
  const yearH = (slot='') => `<span class="yearpick" role="group" aria-label="Ano" data-tool="year" ${slot}><button aria-label="Ano anterior">${ic('chevL')}</button>2026<button aria-label="Ano seguinte" aria-disabled="true">${ic('chevR')}</button></span>`;
  const arrH = (slot='') => `<button class="btn sm arr" data-act="unnamed" data-tool="arr" ${slot} title="Por arrumar: despesas e receitas sem descrição ou categoria">${ic('tray')}<span class="lbl">Por arrumar · </span>${UNNAMED}</button>`;
  const impH = () => `<a class="btn imp" href="#extrato" data-act="goto-extrato" data-tool="imp" title="Importar extrato">${ic('import')}<span class="lbl">Importar extrato</span></a>`;
  const backH = det ? `<a class="back" href="${back}" data-act="back" data-slot="back">${ic('chevL')}${backLabel}</a>` : '';
  const h1 = (extra='') => `<h1 tabindex="-1" id="h1" ${det?'':'data-slot="title"'}>${title}${yearly?'<span class="sr-only"> 2026</span>':''}</h1>${extra}`;
  const tabs = subs.length ? `<nav class="subnav" aria-label="Secções de ${title}">${subs.map(([k,l])=>`<a href="#${r.p}/${k}" data-tab="${r.p}/${k}" data-label="${l}" ${r.s===k?'aria-current="page"':''}>${l}</a>`).join('')}</nav>` : '';
  const labels = Object.values(ADD).map(l=>`<span ${l===ADD[r.p]?'':'class="slot-ghost" aria-hidden="true"'}>${l}</span>`).join('');
  const action = add ? `<button class="btn primary act" data-act="add" data-slot="action">${ic('plus')}<span class="lbls">${labels}</span></button>` : '';
  const persist = `<span class="fresh ${lim?'stale':''}" id="fresh" data-slot="fresh" title="${lim?'Ficheiro aberto às 09:12':'Despesas registadas até 12 dez. Ficheiro lido às 14:05.'}"><span class="dot"></span><span class="long">${lim?'Ficheiro aberto às 09:12':'Despesas até 12 dez · ficheiro lido às 14:05'}</span><span class="short" aria-hidden="true">${lim?'Aberto às 09:12':'Até 12 dez · 14:05'}</span></span><button class="ibtn" data-slot="undo" aria-disabled="true" aria-describedby="undo-why" title="${lim?'No modo limitado não dá para desfazer, porque não há cópias de segurança.':'Não há nada para desfazer.'}">${ic('undo')}<span class="sr-only">Desfazer</span></button><span id="undo-why" class="sr-only">${lim?'No modo limitado não dá para desfazer, porque não há cópias de segurança.':'Não há nada para desfazer.'}</span><button class="ibtn" data-slot="refresh" title="Ler o ficheiro outra vez">${ic('refresh')}<span class="sr-only">Ler o ficheiro outra vez</span></button>`;

  if (HDR==='H') {
    // H · owner's hybrid: left = [‹ origem] h1 + sections; centre = the year, prominent, only where there is one (centred
    // on the header, so it has one place on every page); right = main action + persistent controls.
    const yearBig = yearly ? `<div class="yearbig" role="group" aria-label="Ano" data-slot="year"><button aria-label="Ano anterior">${ic('chevL')}</button><span class="y">2026</span><button aria-label="Ano seguinte" aria-disabled="true">${ic('chevR')}</button></div>` : '';
    return `<div class="pagebar hH"><div class="pb-left">${backH}${h1()}${tabs}</div><div class="pb-mid">${yearBig}</div><div class="pb-right">${action}${persist}</div></div>`;
  }
  if (HDR==='A') {
    // A · each control joins its context: the year is part of the title; «Importar extrato» and «Por arrumar» are in the
    // menu of the main action (split button). Only persistent controls and the main action stay in the header.
    const yearTitle = yearly && ALL_YEARLY(r.p);            // Despesas, Receitas, Contas: every section is yearly
    const yearAfterTabs = yearly && !ALL_YEARLY(r.p);       // Visão geral › Ano: last item of the left flow, nothing after it
    const menuOpen = !!UI['hdr:menu'];
    const split = add ? `<div class="split" data-slot="action">${action.replace(' data-slot="action"','')}<button class="btn primary split-t" data-act="hdr-menu" aria-haspopup="menu" aria-expanded="${menuOpen}" aria-label="Mais formas de registar: importar extrato, ${UNNAMED} por arrumar">${ic('chevD')}<span class="nb" aria-hidden="true">${UNNAMED}</span></button>${menuOpen?`<div class="menu" role="menu"><a role="menuitem" href="#extrato" data-act="goto-extrato">${ic('import')}Importar extrato</a><button role="menuitem" data-act="unnamed">${ic('tray')}Arrumar ${UNNAMED} movimentos</button></div>`:''}</div>` : '';
    return `<div class="pagebar hA"><div class="pb-left">${backH}${h1(yearTitle?`<span data-group="title-year">${yearH()}</span>`:'')}${tabs}${yearAfterTabs?`<span data-group="after-tabs">${yearH()}</span>`:''}</div><div></div><div class="pb-right">${split}${persist}</div></div>`;
  }
  if (HDR==='B') {
    // B · the page's own controls follow the sections, after a divider, left-aligned. Order: Por arrumar, Ano, Importar,
    // so that within a page the only control that comes and goes is the last one (nothing after it moves).
    const tools = [arr?arrH():'', yearly?yearH():'', imp?impH():''].join('');
    return `<div class="pagebar hB"><div class="pb-left">${backH}${h1()}${tabs}${tools?`<span class="pb-div" aria-hidden="true"></span><div class="pb-tools" data-group="tools" role="group" aria-label="Ações da página">${tools}</div>`:''}</div><div></div><div class="pb-right">${action}${persist}</div></div>`;
  }
  // C · two rows: row 1 title + main action + persistent; row 2 sections on the left and the page toolbar on the right.
  // Toolbar right-aligned, the controls that come and go on the left of it: [Importar][Ano][Por arrumar], so Por arrumar
  // and the year keep one place on every page where they exist.
  const row2 = !det && r.p!=='definicoes';
  const tools = [imp?impH():'', yearly?yearH('data-slot="year"'):'', arr?arrH('data-slot="arrumar"'):''].join('');
  return `<div class="pagebar hC ${row2?'two':''}"><div class="pb-left">${backH}${h1()}</div><div></div><div class="pb-right">${action}${persist}</div>${row2?`<div class="pb-row2"><div class="pb-left">${tabs}</div><div></div><div class="pb-tools" data-group="tools" role="group" aria-label="Ações da página">${tools}</div></div>`:''}</div>`;
}

/* ============================ SHELL ============================ */
function shell(r){
  const det = r.detail && DETAILS[r.detail];
  const pg = PAGES.find(x=>x[0]===r.p);
  const title = det ? det.title : r.p==='definicoes' ? 'Definições' : pg[1];
  const yearly = !det && (YEARLY[r.p]||[]).includes(r.s);
  const lim = STORAGE==='lim';
  const ind = STORAGE==='ext' ? {cls:'warn',ico:'warning',st:'Alterado fora da app'} : lim ? {cls:'lim',ico:'doc',st:'Modo limitado · tudo descarregado'} : {cls:'',ico:'check',st:'Guardado'};
  const subs = det || r.p==='definicoes' ? [] : pg[2];
  const add = !det && ADD[r.p] && !(r.p==='receitas'&&r.s==='irs');
  const arr = !det && (yearly||r.s==='geral');
  const imp = !det && (r.p==='despesas'||(r.p==='receitas'&&r.s!=='irs')); // owner, 2026-12-16: only Despesas and Receitas, not IRS
  const back = det ? (det.parent ? '#'+det.parent : (FROM ? '#'+FROM : '#dashboard/geral')) : '';
  const backLabel = det ? (det.parent ? det.parentLabel : (FROM ? labelOf(FROM) : 'Visão geral')) : '';
  return `
  <a class="skip" href="#main-content" data-act="skip">Saltar para o conteúdo</a>
  <header class="topbar ${HDR==='H'?'tbH':''}">
    <a class="brand" href="#dashboard/geral" aria-label="Pé-de-meia, Visão geral"><span class="logo">${ic('chart')}</span><span class="pname">Pé-de-meia</span></a>
    <nav class="nav" aria-label="Páginas">${PAGES.map(([k,l])=>`<a href="#${k}" ${r.p===k&&!(det&&r.detail==='extrato')?'aria-current="page"':''} title="${l}"><span class="lbl-ico">${ic(k)}</span><span class="lbl">${l}</span></a>`).join('')}</nav>
    ${HDR==='H'?`<div class="tb-right"><div class="tsplit" data-group="bar-actions" role="group" aria-label="Registar movimentos">${UNNAMED>0?`<button class="tseg cnt" data-act="unnamed" data-bar="unsorted" aria-label="${UNSORTED_LABEL} · ${UNNAMED}: ${unsortedText()}" title="${unsortedText()}">${ic('tray')}<span class="lbl">${UNSORTED_LABEL}</span><span class="n">${UNNAMED}</span></button>`:''}<a class="tseg" href="#extrato" data-act="goto-extrato" data-bar="import" aria-label="Importar extrato" title="Importar extrato do banco (PDF)" ${det&&r.detail==='extrato'?'aria-current="page"':''}>${ic('docIn')}<span class="lbl">Importar extrato</span></a></div>`:''}
    <button class="indicator ${ind.cls}" aria-describedby="ind-help" data-act="indicator"><span class="ico">${ic(ind.ico)}</span><span class="nm">Casa Silva</span><span class="st">${ind.st}</span></button>
    <a class="gear" href="#definicoes" ${r.p==='definicoes'?'aria-current="page"':''} title="Definições">${ic('definicoes')}<span class="sr-only">Definições</span></a>${HDR==='H'?'</div>':''}
    <span id="ind-help" class="sr-only">Estado da pasta. Abre para ver detalhes e mudar de pasta.</span>
  </header>
  ${pagebar(r,{det,title,yearly,lim,subs,add,arr,imp,back,backLabel})}
  <main id="main-content" tabindex="-1" class="${det?'dpage':''}">${STORAGE==='ext'?`<div class="notice" role="status">${ic('warning')}<span><b>O ficheiro foi alterado noutro programa.</b> Para não perderes nada, vamos usar a versão do ficheiro.</span><button class="btn sm" style="margin-left:auto">Usar a versão do ficheiro</button></div>`:''}${det?'':'<div class="grid" id="grid"></div>'}</main>
  <div id="overlay"></div>`;
}
const labelOf = h => { if (DETAILS[h]) return DETAILS[h].title; const [p,s]=h.split('/'); const pg=PAGES.find(x=>x[0]===p); if(!pg) return 'Voltar'; const sub=pg[2].find(x=>x[0]===s); return sub && pg[2].length>1 ? `${pg[1]} › ${sub[1]}` : pg[1]; };

/* ============================ HELPERS ============================ */
const card = (c, r, inner, cls='', attrs='') => `<section class="card ${cls}" style="--c:${c};--r:${r}" ${attrs}>${inner}</section>`;
const head = (t, right='') => `<div class="chead"><h2>${t}</h2>${right?`<div class="r">${right}</div>`:''}</div>`;
const delta = (v, goodUp, txt) => { const good = goodUp ? v>=0 : v<=0; return `<span class="delta ${Math.abs(v)<1?'neutral':good?'good':'bad'}">${ic(Math.abs(v)<1?'eq':v>0?'up':'down')}${txt}</span>`; };
const morePanel = (act, label, extra='') => `<button class="btn sm ghost more" data-act="${act}" ${extra} aria-haspopup="dialog">${label}${ic('panel')}</button>`;
const morePage = (href, label) => `<a class="more" href="#${href}" data-act="goto-detail">${label}${ic('chevR')}</a>`;
const tableToggle = id => `<button class="btn sm ghost" data-tt="${id}" aria-pressed="${!!UI['tt:'+id]}">${ic(UI['tt:'+id]?'chart':'table')}${UI['tt:'+id]?'Ver gráfico':'Ver como tabela'}</button>`;
// same tolerance everywhere (±5% of the habitual): inside it the state is neutral, so Geral and Despesas never disagree
const habitualDelta = (v, ref, suf='') => { const d=v-ref; if (Math.abs(d) <= ref*.05) return `<span class="delta neutral">${ic('eq')}Dentro do habitual${suf} (${sgn(Math.round(d),eur0)})</span>`; return delta(d,false,`${eur0(Math.abs(d))} ${d<0?'abaixo':'acima'} do habitual${suf}`); };
const stateIcon = s => s==='atrasado'?'warning':s==='a tempo'||s==='quase atingido'?'check':'clock';

/* ============================ MAIN PAGES (no scroll) ============================ */
const VIEWS = {};
VIEWS['dashboard/geral'] = () => {
  const nw12 = NW_NOW - NW[23];
  const bad = PACE_DIFF > habitualToDate*.05;
  return card('1 / span 3','1 / span 3', `<div class="klabel">Disponível agora</div>
      <div class="hnum" data-count="${DISP}">${eur0(DISP)}</div>
      <div style="margin-top:8px">${delta(DISP-DISP_PREV,true,`${sgn(DISP-DISP_PREV,eur0)} desde o início do mês`)}</div>
      <div class="kfoot y1" style="margin-top:auto">Na conta principal.</div>
      <div style="margin-top:6px">${morePanel('panel-disp','Ver a conta')}</div>`, 'hero kpi', 'aria-label="Disponível agora"')
  + card('4 / span 3','1 / span 3', `<div class="klabel">Património</div>
      <div class="hnum sm" data-count="${NW_NOW}">${eur0(NW_NOW)}</div>
      <div style="margin-top:8px">${delta(nw12,true,`${sgn(nw12,short)} em 12 meses`)}</div>
      <div class="cbody" style="margin-top:8px;min-height:24px"><div class="chart" data-chart="spark"></div></div>
      <div style="margin-top:6px">${morePage('dashboard/patrimonio','Ver evolução')}</div>`, 'kpi')
  + card('7 / span 6','1 / span 3', `<div class="chead"><h2>Dezembro até agora</h2><div class="r"><span class="badge" title="Último dia com despesas registadas">despesas até 12 dez</span></div></div>
      <div style="display:flex;align-items:baseline;gap:16px;flex-wrap:wrap"><span class="hnum sm" data-count="${MONTH_SPENT}">${eur0(MONTH_SPENT)}</span><span class="status ${bad?'neg':'pos'}">${ic(bad?'warning':'check')}${PACE_STATE}</span></div>
      <div class="pace" role="img" aria-label="Gasto ${eur0(MONTH_SPENT)}; o habitual até 12 de dezembro é ${eur0(habitualToDate)}; o mês costuma fechar em ${eur0(AVG)}"><div class="fill" style="width:${Math.min(100,MONTH_SPENT/AVG*100)}%"></div><div class="mark" style="left:${habitualToDate/AVG*100}%"></div></div>
      <div class="pace-leg"><span>habitual até 12 dez: ${eur0(habitualToDate)}</span><span>mês habitual: ${eur0(AVG)}</span></div>
      <p style="margin:0;font-size:var(--text-dash-body)">Mais do que o habitual: <button class="linkbtn" data-act="panel-cat" data-n="${UP1.c.n}">${UP1.c.n}</button>, <span class="neg">${sgn(Math.round(UP1.d),eur0)}</span></p>
      <div style="margin-top:4px">${morePanel('panel-month','Ver categorias e últimas despesas')}</div>`, 'kpi', 'aria-label="Dezembro até agora"')
  + card('1 / span 4','4 / span 3', `${head('Receitas de dezembro', `<span class="badge ${MONTH_IN_PENDING>0?'warn':'ok'}">${MONTH_IN_PENDING>0?'Por receber':'Tudo recebido'}</span>`)}
      <div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap"><span class="knum">${eur0(MONTH_IN_RECEIVED)}</span><span class="muted">de ${eur0(MONTH_IN_EXPECTED)} recebidos</span></div>
      <div class="cbody" style="margin-top:6px">${[[`Vencimento da Ana`,PEOPLE[0].net,'recebido a 1 dez'],[`Vencimento do Bruno`,PEOPLE[1].net,'esperado por volta de 23 dez'],['Juros do depósito',otherIn(12),'recebido a 10 dez']].map(([n,v,s])=>`<div class="row"><span class="nm">${n}<br><span class="muted" style="font-size:12px">${s}</span></span><span class="v">${eur0(v)}</span>${s.startsWith('recebido')?`<span class="badge ok">${ic('check')}</span>`:`<span class="badge warn">${ic('clock')}</span>`}</div>`).join('')}</div>`)
  + card('5 / span 5','4 / span 3', `${head('Objetivos', morePage('planear/objetivos','Ver todos'))}<div class="cbody"><div class="plist" data-list="goals-mini"></div></div>`)
  + card('10 / span 3','4 / span 3', `${head('Autonomia')}<div class="klabel">Sem receitas, dava para</div><div class="knum">${dec1(RUNWAY)} meses</div>
      <div class="kfoot">com o disponível e as poupanças</div>
      <div style="margin-top:auto"><div class="pace" style="height:10px" role="img" aria-label="Fundo de emergência a ${pct(EF/(AVG*6))} da meta"><div class="fill" style="width:${EF/(AVG*6)*100}%;background:var(--color-positive)"></div></div><div class="pace-leg"><span>Fundo de emergência: ${dec1(EF/AVG)} de 6 meses</span></div></div>
      <div style="margin-top:4px">${morePage('planear/autonomia','Ver autonomia')}</div>`);
};

VIEWS['dashboard/ano'] = () => {
  const view = ui('ano:view','mes');
  return card('1 / span 4','1 / span 2', `<div class="klabel">Receitas em 2026</div><div class="knum" data-count="${INC26}">${eur0(INC26)}</div><div>${delta(INC26-INC25,true,`${sgn(INC26-INC25,eur0)} do que em 2025`)}</div><div class="kfoot y1">Inclui ${eur0(MONTH_IN_PENDING)} por receber em dezembro</div>`,'kpi')
  + card('5 / span 4','1 / span 2', `<div class="klabel">Despesas regulares em 2026</div><div class="knum" data-count="${EXP26}">${eur0(EXP26)}</div><div>${delta(EXP26-EXP25,false,`${sgn(EXP26-EXP25,eur0)} do que em 2025`)}</div><div class="kfoot y1">Dezembro previsto ao ritmo atual. Extraordinárias à parte.</div>`,'kpi')
  + card('9 / span 4','1 / span 2', `<div class="klabel">Saldo previsto em 2026</div><div class="knum ${SAVE26>=0?'':'neg'}" data-count="${SAVE26}">${eur0(SAVE26)}</div><div>${delta(SAVE26-SAVE25,true,`${sgn(SAVE26-SAVE25,eur0)} do que em 2025`)}</div><div class="kfoot y1">Taxa de poupança: ${pct(SAVE26/INC26)} (2025: ${pct(SAVE25/INC25)})</div>`,'kpi hero')
  + card('1 / span 4','3 / span 4', `${head('O que mudou face a 2025')}<div class="cbody"><ul class="sentences">${yearSentences()}</ul></div><div style="flex:none;margin-top:6px">${morePage('despesas/analise','Ver por categoria')}</div>`)
  + card('5 / span 8','3 / span 4', `${head(view==='mes'?'Receitas e despesas de cada mês':'Saldo acumulado: 2026 face a 2025', `<span class="seg" role="group" aria-label="Vista do gráfico"><button data-act="ano-view" data-v="mes" aria-pressed="${view==='mes'}">Por mês</button><button data-act="ano-view" data-v="acc" aria-pressed="${view==='acc'}">Acumulado</button></span>${tableToggle(view==='mes'?'ym':'yacc')}${morePage('dashboard/ano/comparar','Comparar períodos')}`)}
      ${view==='mes'?`<div class="legend"><span><i class="sw" style="background:var(--color-chart-series-1)"></i>Receitas</span><span><i class="sw" style="background:var(--color-chart-series-2)"></i>Despesas</span><span><i class="sw" style="background:repeating-linear-gradient(45deg,var(--color-chart-series-2) 0 2px,transparent 2px 5px)"></i>Previsão</span><span class="muted">Abre um mês para ver o detalhe</span></div>`:''}
      <div class="cbody"><div class="chart" data-chart="${view==='mes'?'ym':'q3'}"></div></div>`);
};
function yearSentences(){
  const ch = CATS.filter(c=>!FIXED.has(c.n)).map(c=>{ let a=0,b=0; for(let m=1;m<=11;m++){a+=val(c,2026,m);b+=val(c,2025,m);} return {c,d:a-b}; }).sort((x,y)=>y.d-x.d);
  const up = ch.filter(x=>x.d>20).slice(0,2), down = ch.filter(x=>x.d<-20).slice(-2).reverse();
  const link = x => `<button class="linkbtn" data-act="panel-cat" data-n="${x.c.n}">${x.c.n}</button> (<span class="${x.d>0?'neg':'pos'}">${sgn(Math.round(x.d),eur0)}</span>)`;
  return [
    `<li>${ic(SAVE26>=SAVE25?'up':'down')}<span>Poupaste <b>${SAVE26>=SAVE25?'mais':'menos'} ${eur0(Math.abs(SAVE26-SAVE25))}</b> do que em 2025, ao ritmo atual.</span></li>`,
    `<li>${ic('up')}<span>Subiram mais: ${up.map(link).join(' e ')}.</span></li>`,
    `<li>${ic('down')}<span>Desceram mais: ${down.map(link).join(' e ')}.</span></li>`,
    `<li>${ic('doc')}<span>Extraordinárias à parte: <b>${eur0(EXTRA.reduce((s,e)=>s+e[2],0))}</b> (férias de verão, sofá e outras).</span></li>`,
  ].join('');
}

VIEWS['despesas/tabela'] = () => {
  const view = ui('ex:view','mes'), mo = ui('ex:m',12);
  const tot = monthTotal(2026,mo);
  const ctl = `<span class="seg" role="group" aria-label="Vista"><button data-act="ex-view" data-v="mes" aria-pressed="${view==='mes'}">Um mês</button><button data-act="ex-view" data-v="ano" aria-pressed="${view==='ano'}">Ano inteiro</button></span>`;
  if (view==='ano') return card('1 / span 12','1 / span 6', `${head('Despesas de 2026', `${ctl}<span class="muted" style="font-size:13px">Abre um valor para ver e editar as despesas</span>`)}<div class="cbody"><div class="plist" data-list="ex-year"></div></div>`);
  return card('1 / span 8','1 / span 6', `${head(`<span class="stepper" role="group" aria-label="Mês"><button data-act="ex-prev" aria-label="Mês anterior" ${mo<=1?'disabled':''}>‹</button><span aria-live="polite">${ML[mo-1]} de 2026</span><button data-act="ex-next" aria-label="Mês seguinte" ${mo>=12?'disabled':''}>›</button></span>`, ctl)}
      <div class="cbody"><div class="plist" data-list="ex-month" data-m="${mo}"></div></div>`)
  + card('9 / span 4','1 / span 2', `<div class="klabel">Total de ${ML[mo-1]}</div><div class="knum" data-count="${tot}">${eur(tot)}</div><div>${habitualDelta(tot, mo===12?habitualToDate:AVG, mo===12?' até 12 dez':'')}</div>`, 'kpi')
  + card('9 / span 4','3 / span 4', `${head(`Maiores em ${MS[mo-1]}`, morePanel('panel-month','Últimas despesas'))}<div class="cbody"><div class="plist" data-list="top-month" data-m="${mo}"></div></div>`);
};

VIEWS['despesas/analise'] = () => {
  const per = ui('pc:per','ytd');
  const ex = EXTRA.reduce((s,e)=>s+e[2],0);
  return card('1 / span 8','1 / span 6', `${head('Categorias que mais mudaram', `<span class="seg" role="group" aria-label="Período"><button data-act="pc-per" data-v="mes" aria-pressed="${per==='mes'}">Este mês</button><button data-act="pc-per" data-v="ytd" aria-pressed="${per==='ytd'}">Ano até hoje</button></span>${morePage('despesas/analise/categorias','Ver todas')}`)}
      <p class="cap">${per==='mes'?'Dezembro até dia 12 face ao habitual até essa data.':'2026 até novembro face ao mesmo período de 2025.'} Só despesas regulares. Abre uma categoria para ver os meses e as despesas.</p>
      <div class="cbody"><div class="plist" data-list="cats-cmp" data-per="${per}"></div></div>`)
  + card('9 / span 4','1 / span 2', `<div class="klabel">Despesas regulares em 2026</div><div class="knum">${eur0(EXP26)}</div><div class="kfoot">${eur0(EXP26/12)} por mês em média</div>`,'kpi')
  + card('9 / span 4','3 / span 4', `${head('Extraordinárias de 2026', `<span class="knum" style="font-size:18px">${eur0(ex)}</span>`)}<p class="cap y1">Não contam nas médias nem nas comparações.</p><div class="cbody"><div class="plist" data-list="extra"></div></div>`);
};

VIEWS['receitas/resumo'] = () => card('1 / span 4','1 / span 2', `<div class="klabel">Receitas em 2026</div><div class="knum" data-count="${INC26}">${eur0(INC26)}</div><div class="kfoot">recebido e previsto até 31 dez</div>`,'kpi hero')
  + card('5 / span 4','1 / span 2', `<div class="klabel">Por receber</div><div class="knum">${eur0(MONTH_IN_PENDING)}</div><div class="kfoot">Vencimento do Bruno, por volta de 23 dez</div>`,'kpi')
  + card('9 / span 4','1 / span 2', `<div class="klabel">Média por mês</div><div class="knum">${eur0(INC26/12)}</div><div>${delta(INC26-INC25,true,`${sgn((INC26-INC25)/12,eur0)} por mês face a 2025`)}</div>`,'kpi')
  + card('1 / span 12','3 / span 4', `${head('Receitas de cada mês', `${morePanel('panel-people','Por pessoa e do bruto ao líquido')}${tableToggle('inc')}`)}<div class="legend"><span><i class="sw" style="background:var(--color-chart-series-1)"></i>Ana</span><span><i class="sw" style="background:var(--color-chart-series-2)"></i>Bruno</span><span><i class="sw" style="background:var(--color-chart-series-3)"></i>Outras receitas</span><span><i class="sw" style="background:repeating-linear-gradient(45deg,var(--color-text-muted) 0 2px,transparent 2px 5px)"></i>Por receber</span></div><div class="cbody"><div class="chart" data-chart="inc"></div></div>`);
VIEWS['receitas/vencimentos'] = () => { const who = ui('vc:p',0);
  return card('1 / span 12','1 / span 6', `${head(`<span class="seg" role="group" aria-label="Pessoa">${PEOPLE.map((p,i)=>`<button data-act="vc-p" data-i="${i}" aria-pressed="${who===i}">${p.n}</button>`).join('')}</span>`, `<span class="muted" style="font-size:13px">Abre um mês para registar um acerto do recibo</span>`)}<div class="cbody"><div class="plist" data-list="payslips" data-i="${who}"></div></div>`); };
VIEWS['receitas/outras'] = () => { const byc = {}; OTHER.forEach(o=>byc[o[4]]=(byc[o[4]]||0)+o[3]);
  return card('1 / span 8','1 / span 6', `${head('Outras receitas de 2026')}<div class="cbody"><div class="plist" data-list="other"></div></div>`)
  + card('9 / span 4','1 / span 6', `${head('Por categoria')}<div class="cbody">${Object.entries(byc).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`<div class="row"><span class="nm">${k}</span><span class="v">${eur(v)}</span></div>`).join('')}</div>`); };
VIEWS['receitas/irs'] = () => PEOPLE.map((p,i)=>card(`${1+i*6} / span 6`,'1 / span 6', `${head(p.n,'<span class="badge">estimativa</span>')}
    <div class="klabel">${i?'IRS a pagar':'IRS a receber'} na declaração de 2026</div><div class="hnum ${i?'neg':'pos'}" >${i?'−184 €':'+426 €'}</div><div class="kfoot">Estimativa · casados ou em união de facto, tributação conjunta</div>
    <div class="cbody" style="margin-top:12px">${[['Rendimento bruto',p.gross*14],['IRS descontado',p.gross*14*(i?.13:.155)],['Imposto estimado',p.gross*14*(i?.137:.143)],['Segurança Social',p.gross*14*.11]].map(([k,v])=>`<div class="row"><span class="nm">${k}</span><span class="v">${eur(v)}</span></div>`).join('')}</div>`)).join('');

VIEWS['contas/saldos'] = () => {
  const T = [['À ordem',1],['Poupança',2],['Investimento',3]];
  return card('1 / span 8','1 / span 6', `${head('Quanto há em cada conta','<span class="muted" style="font-size:13px">Abre uma conta para ver o IBAN, os titulares e os movimentos</span>')}<div class="cbody"><div class="plist" data-list="accounts"></div></div>`)
  + card('9 / span 4','1 / span 6', `<div class="klabel">Total em contas</div><div class="knum" data-count="${NW_NOW}">${eur0(NW_NOW)}</div>
     <div style="display:flex;height:12px;border-radius:6px;overflow:hidden;gap:2px;margin:12px 0 4px" role="img" aria-label="${T.map(([t])=>`${t} ${pct(sumT(t)/NW_NOW)}`).join(', ')}">${T.map(([t,i])=>`<span style="flex:${sumT(t)};background:var(--color-chart-series-${i})"></span>`).join('')}</div>
     <div class="cbody" style="margin-top:8px">${T.map(([t,i])=>`<div class="row" style="height:auto;padding:10px 0;align-items:flex-start"><i class="sw" style="background:var(--color-chart-series-${i});margin-top:6px"></i><span class="nm">${t}<br><span class="muted" style="font-size:13px">${pct(sumT(t)/NW_NOW)} · ${ACCS.filter(a=>a.t===t).length} contas</span></span><span class="v" style="font-weight:800;font-size:18px">${eur0(sumT(t))}</span></div>`).join('')}</div>
     <div style="flex:none">${morePage('dashboard/patrimonio','Ver evolução do património')}</div>`, 'kpi');
};
VIEWS['contas/movimentos'] = () => card('1 / span 12','1 / span 6', `${head('Reforços e rendimentos de 2026','<span class="muted" style="font-size:13px">Abre um valor para ver ou registar os movimentos desse mês</span>')}<div class="cbody"><div class="plist" data-list="acc-moves"></div></div>`);
VIEWS['contas/saidas'] = () => card('1 / span 8','1 / span 6', `${head('Dinheiro tirado das contas em 2026', `<button class="btn sm primary" data-act="panel-liq">${ic('plus')}Tirar dinheiro de uma conta</button>`)}<div class="cbody"><div class="plist" data-list="liq"></div></div>`)
  + card('9 / span 4','1 / span 2', `<div class="klabel">Total tirado em 2026</div><div class="knum">${eur0(3460)}</div><div class="kfoot">4 saídas</div>`,'kpi');

VIEWS['planear/objetivos'] = () => card('1 / span 12','1 / span 6', `${head('Objetivos', `<button class="btn sm primary" data-act="panel-goal-new">${ic('plus')}Adicionar objetivo</button>`)}<div class="cbody"><div class="plist" data-list="goals"></div></div>`);
VIEWS['planear/simular'] = () => card('1 / span 4','1 / span 6', `${head('Simular uma despesa','<span class="badge">proposta para #180</span>')}
    <div class="field"><label for="s1">Despesa</label><input id="s1" value="Prestação do carro"></div>
    <div class="field"><label for="s2">Valor</label><input id="s2" value="280,00 €"></div>
    <div class="field"><span style="font-weight:700;font-size:14px">Frequência</span><span class="seg" role="group" aria-label="Frequência"><button aria-pressed="false">Uma vez</button><button aria-pressed="true">Todos os meses</button></span></div>
    <div class="field"><label for="s3">A partir de</label><select id="s3"><option>março de 2027</option></select></div>
    <p class="cap" style="margin-top:auto">Nada do que simulares fica guardado.</p>`)
  + card('5 / span 4','1 / span 3', `<div class="klabel">Património em dez 2027</div><div class="knum">${eur0(NW_PROJ[11]-2800)}</div><div>${delta(-2800,true,'−2 800 € face à projeção atual')}</div><div style="margin-top:auto">${morePage('dashboard/patrimonio','Ver a projeção atual')}</div>`,'kpi')
  + card('9 / span 4','1 / span 3', `<div class="klabel">Autonomia</div><div class="knum">${dec1(RUNWAY-1.6)} meses</div><div>${delta(-1.6,true,'−1,6 meses')}</div>`,'kpi')
  + card('5 / span 8','4 / span 3', `${head('Objetivos afetados')}<div class="cbody">${GOALS.slice(0,3).map((g,i)=>`<div class="row"><span class="nm">${g.n}</span><span class="v muted">${g.due||'sem prazo'}</span><span class="badge ${i===0?'warn':'ok'}">${i===0?'atrasa 4 meses':'sem efeito'}</span></div>`).join('')}</div>`);
VIEWS['planear/autonomia'] = () => card('1 / span 6','1 / span 4', `${head('Quanto tempo dura o vosso dinheiro','<span class="badge">proposta para #181</span>')}
      <div class="klabel">Sem receitas, com o Disponível e as poupanças</div>
      <div class="hnum">${dec1(RUNWAY)} meses</div><div class="kfoot">Com a média das despesas regulares, ${eur0(AVG)} por mês</div>
      <div style="margin-top:auto"><div class="klabel">Contando também com os investimentos</div><div class="knum">${dec1(NW_NOW/AVG)} meses</div></div>`, 'hero')
  + card('7 / span 6','1 / span 4', `${head('Fundo de emergência','<span class="badge">proposta para #182</span>')}
      <div class="klabel">Meta: 6 meses de despesas</div><div class="knum">${eur0(EF)} <span class="muted" style="font-size:.55em">de ${eur0(AVG*6)}</span></div>
      <div class="pace" role="img" aria-label="${pct(EF/(AVG*6))} da meta"><div class="fill" style="width:${EF/(AVG*6)*100}%;background:var(--color-positive)"></div></div>
      <div class="pace-leg"><span>${pct(EF/(AVG*6))} da meta</span><span>faltam ${eur0(AVG*6-EF)}</span></div>
      <p class="cap" style="margin-top:auto">Conta usada: «Fundo de emergência». Muda-se em Definições › Contas e poupança.</p>`)
  + card('1 / span 12','5 / span 2', `${head('De onde vem a autonomia')}<div class="cbody" style="display:flex;gap:2px;align-items:stretch;border-radius:12px;overflow:hidden">${[['À ordem',sumT('À ordem'),1],['Poupança',sumT('Poupança'),2],['Investimento',sumT('Investimento'),3]].map(([k,v,i])=>`<div style="flex:${v};background:var(--color-chart-series-${i});color:#fff;padding:8px 14px;display:flex;flex-direction:column;justify-content:center;min-width:0;overflow:hidden"><b style="white-space:nowrap">${k}</b><span style="white-space:nowrap">${dec1(v/AVG)} meses · ${eur0(v)}</span></div>`).join('')}</div>`);

VIEWS['definicoes'] = (s) => {
  const nav = `<nav class="setnav" aria-label="Secções de Definições">${SETTINGS.map(([k,l])=>`<a href="#definicoes/${k}" ${s===k?'aria-current="page"':''}>${l}</a>`).join('')}</nav>`;
  const C = {
    categorias: `${head('Categorias de despesa', `<button class="btn sm">${ic('plus')}Novo grupo</button>`)}<p class="cap">Abre um grupo para mudar os nomes, a ordem e as categorias extraordinárias.</p><div class="cbody"><div class="plist" data-list="set-groups"></div></div>`,
    aparencia: `${head('Aparência')}<div class="cbody">
      <div class="opt"><span class="grow"><b>Tema</b><br><span class="muted" style="font-size:13px">Com «Sistema», passa a escuro à noite se o computador o fizer</span></span><span class="seg" role="group" aria-label="Tema"><button aria-pressed="true">Sistema</button><button aria-pressed="false">Claro</button><button aria-pressed="false">Escuro</button></span></div>
      <div class="opt"><span class="grow"><b>Animações</b></span><span class="seg" role="group" aria-label="Animações"><button aria-pressed="true">Sistema</button><button aria-pressed="false">Reduzidas</button><button aria-pressed="false">Completas</button></span></div>
      <div class="opt"><span class="grow"><b>Voltar à Visão geral</b><br><span class="muted" style="font-size:13px">Ao fim de 10 minutos sem mexer, a app volta à Visão geral. Não volta se tiveres alterações a meio.</span></span><button class="switch" role="switch" aria-checked="true" aria-label="Voltar à Visão geral depois de 10 minutos sem mexer na app" data-act="sw"></button></div>
      <p class="cap" style="margin-top:8px">Estas preferências ficam neste navegador, não no ficheiro de dados.</p></div>`,
    pessoas: `${head('Pessoas')}<div class="cbody">${PEOPLE.map(p=>`<div class="opt"><span class="chip">${p.ini}</span><span class="grow">${p.n}</span><button class="btn sm">Mudar o nome</button></div>`).join('')}<div class="field" style="margin-top:16px;max-width:460px"><label for="sit">Situação familiar para o IRS</label><select id="sit"><option>Casados ou em união de facto, tributação conjunta</option></select></div></div>`,
    ficheiro: `${head('Ficheiro e cópias')}<div class="cbody"><div class="opt"><span class="grow"><b>Pasta</b><br><span class="muted">Casa Silva</span></span><button class="btn sm">Mudar de pasta</button></div><div class="opt"><span class="grow"><b>Cópias de segurança</b><br><span class="muted">48 cópias · a mais recente às 14:05</span></span><button class="btn sm">Ver e repor</button></div><div class="opt"><span class="grow"><b>Voltar a ler o ficheiro</b><br><span class="muted">O ficheiro é lido outra vez quando voltas a esta janela e a cada 5 minutos.</span></span></div><p class="cap" style="margin-top:12px">Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Pé-de-meia.</p></div>`,
  };
  const generic = `${head(SETTINGS.find(x=>x[0]===s)[1])}<div class="cbody" style="max-width:520px"><div class="field"><label for="g1">Campo de exemplo</label><input id="g1" value="…"></div><p class="cap">Um tema por ecrã. As listas longas paginam; editar abre no painel lateral.</p></div>`;
  return card('1 / span 3','1 / span 6', nav) + card('4 / span 9','1 / span 6', C[s]||generic);
};

/* ============================ DETAIL PAGES (scroll allowed) ============================ */
const DVIEWS = {};
DVIEWS['dashboard/patrimonio'] = () => `
  <section class="card">${head('Património de jan 2024 a dez 2026, com projeção até dez 2027', `<label class="muted" style="font-size:14px">Projetar até <select style="height:32px;border-radius:10px"><option>dez 2027</option><option>dez 2030</option></select></label><span class="seg" role="group" aria-label="Vista"><button aria-pressed="true">Total</button><button aria-pressed="false">Por tipo de conta</button></span>`)}
    <div class="legend"><span><i class="sw" style="background:var(--color-chart-series-1)"></i>Real</span><span><i class="sw" style="background:repeating-linear-gradient(90deg,var(--color-chart-series-1) 0 3px,transparent 3px 5px)"></i>Projeção</span></div>
    <div class="chart-h"><div class="chart" data-chart="nw"></div></div>
    <p class="cap">A projeção usa a despesa média dos últimos 12 meses e os pressupostos de Definições › Projeção.</p></section>
  <section class="card">${head('Cada ano')}<div class="chart-h" style="height:260px"><div class="chart" data-chart="years"></div></div></section>
  <section class="card">${head('Mês a mês')}<table class="t"><thead><tr><th>Mês</th><th>Disponível</th><th>Poupança</th><th>Investimento</th><th>Total</th><th>Variação</th></tr></thead><tbody>${NW.map((v,i)=>{const [y,m]=shiftYM(2024,1,i);return [y,m,v,i];}).reverse().map(([y,m,v,i])=>`<tr><td>${ML[m-1]} de ${y}</td><td>${eur0(v*.12)}</td><td>${eur0(v*.46)}</td><td>${eur0(v*.42)}</td><td class="tot">${eur0(v)}</td><td class="${i&&v-NW[i-1]<0?'neg':'pos'}">${i?sgn(v-NW[i-1],eur0):'—'}</td></tr>`).join('')}</tbody></table></section>`;
DVIEWS['dashboard/ano/comparar'] = () => `
  <section class="card"><div style="display:flex;gap:24px;flex-wrap:wrap;align-items:flex-end">
    <div><div class="klabel" style="margin-bottom:6px">Período</div><span class="seg" role="group" aria-label="Período"><button aria-pressed="false">Este mês</button><button aria-pressed="true">Ano até hoje</button><button aria-pressed="false">Últimos 12 meses</button></span></div>
    <div><div class="klabel" style="margin-bottom:6px">Comparar com</div><span class="seg" role="group" aria-label="Comparar com"><button aria-pressed="true">Ano anterior</button><button aria-pressed="false">Período anterior</button></span></div>
    <label style="display:flex;gap:8px;align-items:center;height:36px"><input type="checkbox"> Contar com a previsão para os meses que faltam</label></div>
    <p class="cap" style="margin-top:12px">Janeiro a dezembro de 2026 (dezembro até dia 12) contra o mesmo período de 2025.</p></section>
  <section class="card"><table class="t"><thead><tr><th></th><th>2026</th><th>2025</th><th>Diferença</th></tr></thead><tbody>${[['Receitas',INC26-MONTH_IN_PENDING,INC25,true],['Despesas regulares',yearTotal(2026),yearTotal(2025)*(11+12/31)/12,false],['Extraordinárias',3305,2980,false],['Poupança',SAVE26-1100,SAVE25-900,true]].map(([k,a,b,g])=>`<tr><td>${k}</td><td>${eur0(a)}</td><td>${eur0(b)}</td><td class="${(a-b>=0)===g?'pos':'neg'}">${sgn(a-b,eur0)}</td></tr>`).join('')}</tbody></table></section>
  <section class="card">${head('Mês a mês')}<table class="t"><thead><tr><th>Mês</th><th>Receitas 2026</th><th>Receitas 2025</th><th>Despesas 2026</th><th>Despesas 2025</th><th>Saldo 2026</th></tr></thead><tbody>${MS.map((n,i)=>`<tr><td>${ML[i]}</td><td>${eur0(incomeMonth(i+1))}</td><td>${eur0(incomeMonth(i+1,2025))}</td><td>${eur0(monthTotal(2026,i+1))}</td><td>${eur0(monthTotal(2025,i+1))}</td><td>${sgn(incomeMonth(i+1)-monthTotal(2026,i+1),eur0)}</td></tr>`).join('')}</tbody></table></section>`;
DVIEWS['despesas/analise/categorias'] = () => `
  <section class="card"><div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div class="field" style="margin:0;min-width:280px"><label for="q">Procurar categoria</label><input id="q" type="search" placeholder="Por exemplo, Farmácia"></div><span class="seg" role="group" aria-label="Ordenar"><button aria-pressed="true">Maior diferença</button><button aria-pressed="false">Maior valor</button><button aria-pressed="false">Nome</button></span></div></section>
  <section class="card"><table class="t"><colgroup><col style="width:24%"><col><col><col><col><col style="width:26%"></colgroup><thead><tr><th>Categoria</th><th>2026</th><th>2025</th><th>Diferença</th><th>Peso</th><th style="text-align:left">Últimos 12 meses</th></tr></thead><tbody>${GROUPS.map(([g])=>`<tr class="g"><td colspan="6">${g}</td></tr>`+CATS.filter(c=>c.g===g).map(c=>{let a=0,b=0;for(let m=1;m<=12;m++){a+=val(c,2026,m);b+=val(c,2025,m);} return `<tr><td>${c.n}</td><td>${eur0(a)}</td><td>${eur0(b)}</td><td class="${a>b?'neg':'pos'}">${sgn(a-b,eur0)}</td><td>${pct(a/yearTotal(2026))}</td><td style="text-align:left">${sparkInline(c)}</td></tr>`;}).join('')).join('')}</tbody></table></section>`;
function sparkInline(c){ const v=[...Array(12)].map((_,i)=>val(c,2026,i+1)); const mx=Math.max(...v)||1; return `<svg width="160" height="24" viewBox="0 0 160 24" role="img" aria-label="${c.n}: de ${eur0(v[0])} em janeiro a ${eur0(v[11])} em dezembro"><polyline points="${v.map((x,i)=>`${i/11*156+2},${22-x/mx*20}`).join(' ')}" fill="none" stroke="var(--color-chart-series-1)" stroke-width="2"/></svg>`; }
const STMT = [...Array(23)].map((_,i)=>{ const inc = i===4||i===13||i===19; const c = CATS[(i*7)%CATS.length];
  return {d:`${1+((i*5)%12)} dez`, t: inc ? ['Transferência recebida','Juros','Reembolso'][i%3] : ['Supermercado','Farmácia','Bomba de gasolina','Restaurante','Livraria','Ginásio','Loja online','Café'][i%8]+' '+(100+i*37%900), v: inc? 40+i*7.5 : 6+((i*53)%140)+.35, c: inc?'Outras':c.n, inc, st: i<3?'ja':i===7?'fora':'novo'}; });
// Recorded in the workbook for December but absent from the statement (e.g. paid in cash or by another card).
const NOT_IN_STMT = [{d:'—', t:'Mercado', v:18.4, c:CATS[0].n, inc:false},{d:'—', t:'Cabeleireiro', v:25, c:CATS[1%CATS.length].n, inc:false}];
DVIEWS['extrato'] = () => { const step = ui('st:step',2); const nNew = STMT.filter(x=>x.st==='novo'&&!x.inc).length, nInc = STMT.filter(x=>x.inc).length;
  const steps = `<div class="steps" aria-label="Passos">${['Ficheiro e período','Rever','Concluído'].map((s,i)=>`${i?'<span class="ln"></span>':''}<span class="s ${i+1===step?'on':i+1<step?'done':''}" ${i+1===step?'aria-current="step"':''}><span class="n">${i+1<step?'✓':i+1}</span>${s}</span>`).join('')}</div>`;
  if (step===1) return `<section class="card">${steps}<div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;max-width:900px;margin-top:16px">
      <div><div class="field"><label for="sp">Período do extrato</label><select id="sp"><option>dezembro de 2026</option></select><span class="hint">Tem período próprio, independente do ano das páginas.</span></div>
      <div class="field"><label for="sf">Extrato do banco (PDF)</label><input id="sf" type="file"></div><div class="field"><label for="pw">Palavra-passe (se tiver)</label><input id="pw" type="password"></div></div>
      <p class="muted" style="font-size:14px;align-self:center">O extrato traz despesas e receitas. O PDF é lido no teu computador. Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Pé-de-meia.</p></div>
      <button class="btn primary" data-act="st-go" data-s="2">Ler extrato</button></section>`;
  if (step===3) return `<section class="card">${steps}<div class="empty" style="height:auto;padding:24px 0"><h2>Extrato de dezembro importado</h2><p class="muted">${nNew+nInc} movimentos registados. Podes desfazer a importação toda de uma vez.</p><div style="display:flex;gap:8px"><a class="btn primary" href="#despesas/tabela">Ver despesas</a><a class="btn" href="#receitas/outras">Ver receitas</a></div></div></section>`;
  const grp = (title, rows, note) => `<section class="card">${head(`${title} · ${rows.length}`)}${note?`<p class="cap">${note}</p>`:''}<table class="t"><colgroup><col style="width:80px"><col><col style="width:110px"><col style="width:120px"><col style="width:240px"></colgroup><thead><tr><th>Data</th><th style="text-align:left">Descrição</th><th>Tipo</th><th>Valor</th><th style="text-align:left">Categoria</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${x.d}</td><td style="text-align:left">${x.t}</td><td>${x.inc?'<span class="badge ok">receita</span>':'<span class="badge">despesa</span>'}</td><td class="${x.inc?'pos':''}">${x.inc?'+':''}${eur(x.v)}</td><td style="text-align:left"><select aria-label="Categoria de ${x.t}" style="height:30px;border-radius:8px;border:1px solid var(--color-border-strong);background:var(--color-surface);max-width:230px"><option>${x.c}</option></select></td></tr>`).join('')}</tbody></table></section>`;
  return `<section class="card">${steps}<p class="cap" style="margin-top:10px">Extrato de dezembro de 2026 · 23 movimentos lidos · as datas vêm do extrato.</p></section>`
    + grp('Por registar', STMT.filter(x=>x.st==='novo'), 'Despesas e receitas que ainda não estão no ficheiro de dados. Confirma a categoria antes de adicionar.')
    + grp('Já registados', STMT.filter(x=>x.st==='ja'), 'Já estavam no ficheiro de dados. Ficam como estão; só se acrescenta a data e a descrição que faltavam.')
    + grp('Registados, mas não estão no extrato', NOT_IN_STMT, 'Estão no ficheiro de dados de dezembro, mas não aparecem no extrato. Talvez tenham sido pagos em dinheiro ou com outro cartão. Não mudam.')
    + grp('Fora do período', STMT.filter(x=>x.st==='fora'), 'Têm data de novembro. Não são adicionados.')
    + `<div class="actionbar"><button class="btn" data-act="st-go" data-s="1">Voltar</button><span class="muted" style="font-size:14px">${nNew} despesas e ${nInc} receitas por registar</span><button class="btn primary" data-act="st-go" data-s="3" style="margin-left:auto">Adicionar ${nNew+nInc} movimentos</button></div>`; };

/* ============================ PAGINATED LISTS (main pages) ============================ */
const LISTS = {};
const cssNum = (n,d) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n)) || d;
function renderList(el){
  const key = el.dataset.list, spec = LISTS[key](el);
  const H = el.clientHeight, rh = spec.rowH || cssNum('--size-row',40), ph = cssNum('--size-pager',36);
  const items = spec.items; const hd = spec.head ? rh : 0;
  let per = Math.max(1, Math.floor((H - hd) / rh)), pages = Math.ceil(items.length / per);
  if (pages > 1){ per = Math.max(1, Math.floor((H - ph - hd) / rh)); pages = Math.ceil(items.length/per); }
  const pk = 'pg:'+key+(el.dataset.i||'')+(el.dataset.m||'')+(el.dataset.per||''); const pg = Math.min(UI[pk]||0, pages-1); UI[pk]=pg;
  const slice = items.slice(pg*per, pg*per+per);
  el.innerHTML = `<div class="prows">${spec.render(slice, per)}</div>${pages>1?`<div class="pager"><span class="dots" aria-hidden="true">${pages<=12?[...Array(pages)].map((_,i)=>`<i class="${i===pg?'on':''}"></i>`).join(''):''}</span><span aria-live="polite">${spec.label?spec.label(pg*per+1, Math.min(items.length,pg*per+per), items.length):`${pg*per+1}–${Math.min(items.length,pg*per+per)} de ${items.length}`}</span><button aria-label="Página anterior" data-pg="${pk}" data-d="-1" ${pg===0?'disabled':''}>‹</button><button aria-label="Página seguinte" data-pg="${pk}" data-d="1" ${pg>=pages-1?'disabled':''}>›</button></div>`:''}`;
}
const groupedCats = () => { const items=[]; GROUPS.forEach(([g])=>{ items.push({grp:g}); CATS.filter(c=>c.g===g).forEach(c=>items.push({c})); }); return items; };
// a page never starts with an orphan row: if the first row isn't a group header, repeat the group name («(cont.)»)
const withCont = s => s[0] && !s[0].grp ? [{grp:s[0].c.g+' (cont.)'}].concat(s.slice(0,-1)) : s;
LISTS['goals-mini'] = () => ({ items: [...GOALS].sort((a,b)=>(a.state==='atrasado'?-1:0)-(b.state==='atrasado'?-1:0)), rowH: 56, render: s => s.map(g=>`<div class="goal" style="height:56px"><div class="top"><button class="linkbtn" style="font-weight:700;text-decoration:none" data-act="panel-goal" data-n="${g.n}">${g.n}</button><span class="status ${g.state==='atrasado'?'neg':g.state==='sem prazo'?'muted':'pos'}" style="font-size:13px">${ic(stateIcon(g.state))}${g.state}</span></div><div class="minibar" role="img" aria-label="${pct(g.have/g.goal)}"><span style="width:${g.have/g.goal*100}%;background:${g.state==='atrasado'?'var(--color-negative)':'var(--color-primary)'}"></span></div></div>`).join(''), label:(a,b,n)=>`${a}–${b} de ${n} objetivos` });
LISTS['goals'] = (el) => { const W = el.clientWidth, H = el.clientHeight, ph = cssNum('--size-pager',36); const cols = Math.max(1, Math.floor(W/320)); const cardH = 176; const rows = Math.max(1, Math.floor((H - ph + 12)/(cardH+12)));
  return { items: GOALS, rowH: (H - ph - 1)/(rows*cols), render: s => `<div style="display:grid;grid-template-columns:repeat(${cols},1fr);grid-auto-rows:${cardH}px;gap:12px">${s.map(g=>`<button class="gcard" style="text-align:left;font:inherit;color:inherit;background:var(--color-surface);cursor:pointer" data-act="panel-goal" data-n="${g.n}"><span style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:17px">${g.n}</b><span class="status ${g.state==='atrasado'?'neg':g.state==='sem prazo'?'muted':'pos'}" style="font-size:13px">${ic(stateIcon(g.state))}${g.state}</span></span><span class="knum" style="font-size:clamp(22px,3vh,32px)">${eur0(g.have)} <span class="muted" style="font-size:.55em">de ${eur0(g.goal)}</span></span><span class="minibar" style="display:block"><span style="width:${g.have/g.goal*100}%;background:${g.state==='atrasado'?'var(--color-negative)':'var(--color-primary)'}"></span></span><span class="muted" style="font-size:14px">${g.due?`até ${g.due} · Precisas de ${eur0(g.need)} por mês · estás a pôr ${eur0(g.pace)}`:`sem prazo · ${pct(g.have/g.goal)}`}</span></button>`).join('')}</div>`, label:(a,b,n)=>`${a}–${b} de ${n} objetivos` }; };
LISTS['cats-cmp'] = (el) => { const mes = el.dataset.per==='mes';
  const d = CATS.filter(c=>!FIXED.has(c.n)).map(c=>{ if (mes) return {c, v: val(c,2026,12), d: val(c,2026,12)-catToDate(c)}; let a=0,b=0; for(let m=1;m<=11;m++){a+=val(c,2026,m);b+=val(c,2025,m);} return {c, v:a, d:a-b}; }).sort((x,y)=>Math.abs(y.d)-Math.abs(x.d));
  const mx = Math.max(...d.map(x=>Math.abs(x.d)));
  return { items: d, head:true, render: s => `<div class="row" style="font-size:12px;font-weight:800;color:var(--color-text-muted);text-transform:uppercase;letter-spacing:.05em"><span class="nm">Categoria</span><span class="v" style="width:96px">${mes?'Dezembro':'2026'}</span><span style="width:38%;text-align:center">Diferença</span><span class="v" style="width:82px"></span></div>${s.map(x=>`<div class="row"><button class="rowbtn" data-act="panel-cat" data-n="${x.c.n}"><span class="nm">${x.c.n}</span><span class="v" style="width:96px">${eur0(x.v)}</span><span class="dbar" aria-hidden="true"><span class="${x.d>0?'up':'down'}" style="width:${Math.abs(x.d)/mx*50}%"></span></span><span class="v ${x.d>0?'neg':'pos'}" style="width:82px">${sgn(Math.round(x.d),eur0)}</span></button></div>`).join('')}`, label:(a,b,n)=>`${a}–${b} de ${n} categorias` }; };
LISTS['ex-month'] = (el) => { const m = +el.dataset.m;
  return { items: groupedCats(), head:true, render: s => `<table class="t"><colgroup><col style="width:40%"><col><col><col></colgroup><thead><tr><th>Categoria</th><th>${MS[m-1]} 2026</th><th>Habitual${m===12?' até 12 dez':''}</th><th>Diferença</th></tr></thead><tbody>${withCont(s).map(x=>x.grp?`<tr class="g"><td colspan="4">${x.grp}</td></tr>`:(()=>{const v=val(x.c,2026,m),a=m===12?catToDate(x.c):avg12c(x.c),dd=v-a;return `<tr><td>${x.c.n}</td><td class="cell" tabindex="0" role="button" aria-label="${x.c.n}, ${ML[m-1]}: ${eur(v)}. Abrir despesas" data-act="panel-cell" data-n="${x.c.n}" data-m="${m}">${eur(v)}</td><td class="muted">${eur(a)}</td><td class="${dd>0.5?'neg':'pos'}">${sgn(dd)}</td></tr>`})()).join('')}</tbody></table>`, label:(a,b,n)=>`Linhas ${a}–${b} de ${n}` }; };
LISTS['ex-year'] = (el) => { const W = el.clientWidth; const nm = Math.max(3, Math.min(12, Math.floor((W - 200 - 100)/86))); const off = Math.min(ui('ex:off', 12-nm), 12-nm); const months = [...Array(nm)].map((_,i)=>off+i+1);
  return { items: groupedCats(), head:true, render: s => `<table class="t"><colgroup><col style="width:200px">${months.map(()=>'<col>').join('')}<col style="width:100px"></colgroup><thead><tr><th>${nm<12?`<span style="display:inline-flex;gap:4px;align-items:center"><button class="ibtn" style="width:28px;height:28px" data-act="ex-off" data-d="-1" aria-label="Meses anteriores" ${off<=0?'disabled':''}>‹</button><button class="ibtn" style="width:28px;height:28px" data-act="ex-off" data-d="1" aria-label="Meses seguintes" ${off+nm>=12?'disabled':''}>›</button></span>`:'Categoria'}</th>${months.map(m=>`<th class="${m===12?'cur':''}">${MS[m-1]}</th>`).join('')}<th>Total</th></tr></thead><tbody>${withCont(s).map(x=>x.grp?`<tr class="g"><td colspan="${months.length+2}">${x.grp}</td></tr>`:`<tr><td>${x.c.n}</td>${months.map(m=>`<td class="cell ${m===12?'cur':''}" tabindex="0" role="button" aria-label="${x.c.n}, ${ML[m-1]}: ${eur(val(x.c,2026,m))}. Abrir despesas" data-act="panel-cell" data-n="${x.c.n}" data-m="${m}">${eur(val(x.c,2026,m)).replace(' €','')}</td>`).join('')}<td class="tot">${eur([...Array(12)].reduce((t,_,i)=>t+val(x.c,2026,i+1),0)).replace(' €','')}</td></tr>`).join('')}</tbody></table>`, label:(a,b,n)=>`Linhas ${a}–${b} de ${n} · ${MS[months[0]-1]} a ${MS[months.at(-1)-1]}` }; };
LISTS['top-month'] = (el) => { const m=+el.dataset.m; return { items: [...CATS].sort((a,b)=>val(b,2026,m)-val(a,2026,m)).slice(0,8), render: s => s.map(c=>`<div class="row"><button class="rowbtn" data-act="panel-cell" data-n="${c.n}" data-m="${m}"><span class="nm">${c.n}</span><span class="v">${eur(val(c,2026,m))}</span></button></div>`).join('') }; };
LISTS['extra'] = () => ({ items: EXTRA, render: s => s.map(e=>`<div class="row"><span class="nm">${e[0]}</span><span class="muted">${MS[e[1]-1]}</span><span class="v" style="width:96px">${eur(e[2])}</span></div>`).join('') });
LISTS['payslips'] = (el) => { const p = PEOPLE[+el.dataset.i];
  return { items: [...Array(12)].map((_,i)=>i+1), head:true, render: s => `<table class="t"><thead><tr><th>Mês</th><th>Bruto</th><th>IRS descontado</th><th>Segurança Social</th><th>Líquido</th><th>Estado</th></tr></thead><tbody>${s.map(m=>{const g=p.gross*(m===6||m===11?2:1); const pend = m===12 && p.n==='Bruno'; return `<tr><td>${ML[m-1]}</td><td class="cell" tabindex="0" role="button" data-act="panel-payslip" data-m="${m}" data-i="${el.dataset.i}">${eur(g)}</td><td>${eur(g*.14)}</td><td>${eur(g*.11)}</td><td class="tot">${eur(incomeOf(p,m))}</td><td>${pend?`<span class="badge warn">${ic('clock')} por receber</span>`:`<span class="badge ok">${ic('check')} recebido</span>`}</td></tr>`}).join('')}</tbody></table>`, label:(a,b)=>`${ML[a-1]} a ${ML[b-1]}` }; };
LISTS['other'] = () => ({ items: OTHER, head:true, render: s => `<table class="t"><colgroup><col style="width:110px"><col><col style="width:160px"><col style="width:120px"></colgroup><thead><tr><th>Data</th><th style="text-align:left">Descrição</th><th style="text-align:left">Categoria</th><th>Valor</th></tr></thead><tbody>${s.map(o=>`<tr><td>${o[1]}</td><td style="text-align:left">${o[0]}</td><td style="text-align:left">${o[4]}</td><td>${eur(o[3])}</td></tr>`).join('')}</tbody></table>` });
LISTS['accounts'] = () => { const items=[]; ['À ordem','Poupança','Investimento'].forEach(t=>{ items.push({grp:t}); ACCS.filter(a=>a.t===t).forEach(a=>items.push({a})); });
  return { items, render: s => s.map(x=>x.grp?`<div class="row grp">${x.grp}</div>`:`<div class="row"><button class="rowbtn" data-act="panel-acc" data-n="${x.a.n}"><span class="chips" role="img" aria-label="Titulares: ${x.a.h.map(h=>PEOPLE.find(p=>p.ini===h).n).join(' e ')}">${x.a.h.map(h=>`<span class="chip" aria-hidden="true">${h}</span>`).join('')}</span><span class="nm"><b>${x.a.n}</b> <span class="muted" style="font-size:13px">${x.a.bank}</span></span><span class="v ${x.a.d>=0?'pos':'neg'}" style="width:130px;font-size:13px">${sgn(x.a.d,eur0)} em 2026</span><span class="v" style="width:120px;font-weight:800">${eur(x.a.s)}</span></button></div>`).join('') }; };
LISTS['acc-moves'] = (el) => { const W = el.clientWidth; const nm = Math.max(3, Math.min(12, Math.floor((W - 220 - 100)/86))); const months=[...Array(nm)].map((_,i)=>12-nm+i+1); const items = ACCS.filter(a=>a.t!=='Disponível');
  return { items, head:true, render: s => `<table class="t"><colgroup><col style="width:220px">${months.map(()=>'<col>').join('')}<col style="width:100px"></colgroup><thead><tr><th>Conta</th>${months.map(m=>`<th class="${m===12?'cur':''}">${MS[m-1]}</th>`).join('')}<th>Total</th></tr></thead><tbody>${s.map(a=>`<tr><td>${a.n}</td>${months.map(m=>`<td class="cell ${m===12?'cur':''}" tabindex="0" role="button" data-act="panel-acc" data-n="${a.n}">${eur0(a.d/12*(m===12?.5:1))}</td>`).join('')}<td class="tot">${eur0(a.d)}</td></tr>`).join('')}</tbody></table>` }; };
LISTS['liq'] = () => ({ items: [['3 mar','Depósito a prazo','Obras na casa de banho',1800],['14 jul','Conta da Ana','Férias de verão',900],['2 set','PPR do Bruno','Reforma do PPR (resgate parcial)',460],['20 nov','Depósito a prazo','Seguro do carro',300]], head:true, render: s => `<table class="t"><colgroup><col style="width:90px"><col style="width:200px"><col><col style="width:120px"></colgroup><thead><tr><th>Data</th><th style="text-align:left">Conta</th><th style="text-align:left">Para onde foi</th><th>Valor</th></tr></thead><tbody>${s.map(r=>`<tr><td>${r[0]}</td><td style="text-align:left">${r[1]}</td><td style="text-align:left">${r[2]}</td><td>${sgn(-r[3])}</td></tr>`).join('')}</tbody></table>` });
LISTS['set-groups'] = () => ({ items: GROUPS, render: s => s.map(([g,cs])=>`<div class="row"><button class="rowbtn" data-act="panel-setgroup" data-n="${g}"><span class="nm"><b>${g}</b> <span class="muted">· ${cs.map(c=>c[0]).join(', ')}</span></span><span class="badge">${cs.length} categorias</span></button></div>`).join('') });
// chart-as-table, paginated inside the same card
const TABLES = {
  ym: () => ({ cols:['Mês','Receitas','Despesas','Saldo'], rows: MS.map((n,i)=>{const r=incomeMonth(i+1), d=monthTotal(2026,i+1)*(i===11?TODAY.days/DATA_UNTIL:1); return [ML[i]+(i===11?' (previsão)':''),eur0(r),eur0(d),sgn(r-d,eur0)];}) }),
  yacc: () => ({ cols:['Mês','2026','2025'], rows: accSeries().c26.map((v,i)=>[ML[i], eur0(v), eur0(accSeries().c25[i])]) }),
  inc: () => ({ cols:['Mês','Ana','Bruno','Outras','Total'], rows: MS.map((n,i)=>{const o=otherIn(i+1), a=incomeOf(PEOPLE[0],i+1), b=incomeOf(PEOPLE[1],i+1); return [ML[i],eur(a),i===11?'por receber':eur(b),eur(o),eur(a+b+o)]}) }),
};
LISTS['tt'] = (el) => { const t = TABLES[el.dataset.t](); return { items: t.rows, head:true, render: s => `<table class="t"><thead><tr>${t.cols.map(c=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${s.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` }; };

/* ============================ CHARTS (inline SVG sized to the card) ============================ */
function accSeries(){ let a=0,b=0; const c26=[],c25=[]; for(let m=1;m<=12;m++){ a+=incomeMonth(m)-monthTotal(2026,m)*(m===12?TODAY.days/DATA_UNTIL:1)-EXTRA.filter(e=>e[1]===m).reduce((s,e)=>s+e[2],0); b+=incomeMonth(m,2025)-monthTotal(2025,m)-(m===7?1400:0); c26.push(a); c25.push(b);} return {c26,c25}; }
function axisY(min,max,h,pad,w,fmt){ let out=''; for(let i=0;i<=3;i++){ const v=min+(max-min)*i/3; const y=h-pad.b-(h-pad.t-pad.b)*i/3; out+=`<line x1="${pad.l}" x2="${w-pad.r}" y1="${y}" y2="${y}" stroke="var(--color-chart-grid)"/><text x="${pad.l-6}" y="${y+4}" text-anchor="end">${fmt(v)}</text>`;} return out; }
function hover(n,X,tip,pad,h,act){ let out=''; const w = n>1 ? Math.abs(X(1)-X(0)) : 20; for(let i=0;i<n;i++) out+=`<rect x="${X(i)-w/2}" y="${pad.t}" width="${w}" height="${Math.max(0,h-pad.t-pad.b)}" fill="transparent" data-tip="${tip(i)}" ${act?`data-act="${act}" data-m="${i+1}" style="cursor:pointer"`:''}/>`; return out; }
const CHARTS = {
  spark(el,w,h){ const d = NW.slice(-12); const mn=Math.min(...d), mx=Math.max(...d); const pts=d.map((v,i)=>`${i/(d.length-1)*w},${h-3-(v-mn)/(mx-mn||1)*(h-6)}`).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Património nos últimos 12 meses, de ${eur0(d[0])} a ${eur0(d.at(-1))}"><polyline points="${pts}" fill="none" stroke="var(--color-chart-series-1)" stroke-width="2" stroke-linecap="round"/></svg>`; },
  nw(el,w,h){ const pad={l:70,r:12,t:12,b:24}; const all = NW.concat(NW_PROJ); const mn=Math.floor(Math.min(...all)/10000)*10000, mx=Math.ceil(Math.max(...all)/10000)*10000; const n=all.length;
    const X=i=>pad.l+i/(n-1)*(w-pad.l-pad.r), Y=v=>h-pad.b-(v-mn)/(mx-mn)*(h-pad.t-pad.b);
    const real = NW.map((v,i)=>`${X(i)},${Y(v)}`).join(' '), proj = [NW_NOW].concat(NW_PROJ).map((v,i)=>`${X(i+35)},${Y(v)}`).join(' ');
    let xl=''; for (let i=0;i<n;i+=12){ const [y]=shiftYM(2024,1,i); xl+=`<text x="${X(i)}" y="${h-6}">jan ${y}</text>`; }
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Património de jan 2024 a dez 2026 e projeção até dez 2027; hoje ${eur0(NW_NOW)}">${axisY(mn,mx,h,pad,w,short)}${xl}
      <polygon points="${pad.l},${Y(mn)} ${real} ${X(35)},${Y(mn)}" fill="var(--color-chart-series-1)" opacity=".12"/>
      <polyline points="${real}" fill="none" stroke="var(--color-chart-series-1)" stroke-width="2.5" stroke-linejoin="round"/>
      <polyline points="${proj}" fill="none" stroke="var(--color-chart-series-1)" stroke-width="2.5" stroke-dasharray="5 5"/>
      <line x1="${X(35)}" x2="${X(35)}" y1="${pad.t}" y2="${h-pad.b}" stroke="var(--color-text)"/><text x="${X(35)+6}" y="${pad.t+12}" style="fill:var(--color-text);font-weight:700">hoje · ${eur0(NW_NOW)}</text>
      ${hover(n,X,i=>{const [y,m]=shiftYM(2024,1,i);return `${MS[m-1]} ${y}: ${eur0(all[i])}${i>35?' (projeção)':''}`},pad,h)}</svg>`; },
  years(el,w,h){ const pad={l:70,r:12,t:10,b:24}; const ys=[[2024,NW[11]-NW[0]+6000],[2025,NW[23]-NW[11]],[2026,NW[35]-NW[23]]]; const mx=Math.max(...ys.map(y=>y[1]))*1.15; const bw=(w-pad.l-pad.r)/3;
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Quanto o património cresceu em cada ano">${axisY(0,mx,h,pad,w,short)}${ys.map(([y,v],i)=>`<rect x="${pad.l+i*bw+bw*.3}" y="${h-pad.b-v/mx*(h-pad.t-pad.b)}" width="${bw*.4}" height="${v/mx*(h-pad.t-pad.b)}" rx="4" fill="var(--color-chart-series-1)"/><text x="${pad.l+i*bw+bw/2}" y="${h-6}" text-anchor="middle">${y}</text><text x="${pad.l+i*bw+bw/2}" y="${h-pad.b-v/mx*(h-pad.t-pad.b)-6}" text-anchor="middle" style="fill:var(--color-text);font-weight:700">${sgn(v,short)}</text>`).join('')}</svg>`; },
  ym(el,w,h){ const pad={l:62,r:8,t:8,b:22}; const inc=MS.map((_,i)=>incomeMonth(i+1)), exp=MS.map((_,i)=>monthTotal(2026,i+1)); const projD = MONTH_SPENT/DATA_UNTIL*TODAY.days; const mx=Math.max(...inc,...exp,projD)*1.08; const gw=(w-pad.l-pad.r)/12; const Y=v=>h-pad.b-v/mx*(h-pad.t-pad.b);
    let out=`<defs><pattern id="hx" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="var(--color-chart-series-2)" stroke-width="2"/></pattern><pattern id="hx1" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="var(--color-chart-series-1)" stroke-width="2"/></pattern></defs>`+axisY(0,mx,h,pad,w,short);
    MS.forEach((n,i)=>{ const x=pad.l+i*gw+gw*.14, bw=gw*.34; const pend = i===11 ? MONTH_IN_PENDING : 0;
      out+=`<rect x="${x}" y="${Y(inc[i])}" width="${bw}" height="${pend?Y(inc[i]-pend)-Y(inc[i]):h-pad.b-Y(inc[i])}" rx="3" fill="${pend?'url(#hx1)':'var(--color-chart-series-1)'}" ${pend?'stroke="var(--color-chart-series-1)"':''}/>${pend?`<rect x="${x}" y="${Y(inc[i]-pend)}" width="${bw}" height="${h-pad.b-Y(inc[i]-pend)}" rx="3" fill="var(--color-chart-series-1)"/>`:''}`;
      if (i===11) out+=`<rect x="${x+bw+2}" y="${Y(projD)}" width="${bw}" height="${Y(exp[i])-Y(projD)}" rx="3" fill="url(#hx)" stroke="var(--color-chart-series-2)"/>`;
      out+=`<rect x="${x+bw+2}" y="${Y(exp[i])}" width="${bw}" height="${h-pad.b-Y(exp[i])}" rx="3" fill="var(--color-chart-series-2)"/><text x="${x+bw+1}" y="${h-6}" text-anchor="middle">${n}</text>`; });
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Receitas e despesas de cada mês de 2026">${out}${hover(12,i=>pad.l+i*gw+gw/2,i=>`${ML[i]}: receitas ${eur0(inc[i])} · despesas ${eur0(exp[i])}${i===11?` (previsão ${eur0(projD)})`:''}`,pad,h,'panel-monthof')}</svg>`; },
  q3(el,w,h){ const pad={l:62,r:10,t:10,b:22}; const {c26,c25}=accSeries(); const mx=Math.max(...c26,...c25)*1.08; const X=i=>pad.l+i/11*(w-pad.l-pad.r), Y=v=>h-pad.b-Math.max(0,v)/mx*(h-pad.t-pad.b);
    const pl=(arr,a,b)=>arr.slice(a,b+1).map((v,i)=>`${X(i+a)},${Y(v)}`).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Saldo acumulado de 2026, com previsão em dezembro: ${eur0(c26[11])}; 2025: ${eur0(c25[11])}">${axisY(0,mx,h,pad,w,short)}
      <polyline points="${pl(c25,0,11)}" fill="none" stroke="var(--color-border-strong)" stroke-width="2"/><polyline points="${pl(c26,0,10)}" fill="none" stroke="var(--color-chart-series-1)" stroke-width="2.5"/><polyline points="${pl(c26,10,11)}" fill="none" stroke="var(--color-chart-series-1)" stroke-width="2.5" stroke-dasharray="5 4"/>
      <text x="${X(11)}" y="${Y(c25[11])+16}" text-anchor="end">2025</text><text x="${X(11)}" y="${Y(c26[11])-8}" text-anchor="end" style="fill:var(--color-text);font-weight:700">2026</text>
      ${MS.map((n,i)=>`<text x="${X(i)}" y="${h-6}" text-anchor="middle">${n}</text>`).join('')}${hover(12,X,i=>`${ML[i]}: 2026 ${eur0(c26[i])}${i===11?' (previsão)':''} · 2025 ${eur0(c25[i])}`,pad,h)}</svg>`; },
  inc(el,w,h){ const pad={l:62,r:8,t:8,b:22}; const rows=MS.map((_,i)=>[incomeOf(PEOPLE[0],i+1),incomeOf(PEOPLE[1],i+1),otherIn(i+1)]); const mx=Math.max(...rows.map(r=>r[0]+r[1]+r[2]))*1.08; const bw=(w-pad.l-pad.r)/12; const Y=v=>(h-pad.t-pad.b)*v/mx;
    let out=`<defs><pattern id="hatch2" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="var(--color-text-muted)" stroke-width="2"/></pattern></defs>`+axisY(0,mx,h,pad,w,short);
    rows.forEach((r,i)=>{ let y=h-pad.b; const x=pad.l+i*bw+bw*.2, bwi=bw*.6; r.forEach((v,k)=>{ if(!v) return; const hh=Y(v); y-=hh; const pend = i===11&&k===1; out+=`<rect x="${x}" y="${y+1}" width="${bwi}" height="${Math.max(0,hh-2)}" rx="3" fill="${pend?'url(#hatch2)':`var(--color-chart-series-${k+1})`}" ${pend?'stroke="var(--color-text-muted)"':''}/>`; }); out+=`<text x="${x+bwi/2}" y="${h-6}" text-anchor="middle">${MS[i]}</text>`; });
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Receitas de cada mês de 2026 por fonte">${out}${hover(12,i=>pad.l+i*bw+bw/2,i=>`${ML[i]}: Ana ${eur0(rows[i][0])} · Bruno ${eur0(rows[i][1])}${i===11?' (por receber)':''} · outras ${eur0(rows[i][2])}`,pad,h)}</svg>`; },
};

/* ============================ SIDE PANEL (non-modal, may scroll) ============================ */
let PANEL = null, ORIGIN = null;
function openPanel(origin, title, sub, body){
  ORIGIN = origin; PANEL = {title, sub, body};
  drawPanel(); document.querySelector('.panel .ibtn').focus();
}
function drawPanel(){
  const ov = document.getElementById('overlay'); if (!ov) return;
  document.querySelectorAll('.card.open').forEach(c=>c.classList.remove('open'));
  if (!PANEL){ ov.innerHTML=''; return; }
  const oc = ORIGIN && document.body.contains(ORIGIN) && ORIGIN.closest('.card'); if (oc) oc.classList.add('open');
  ov.innerHTML = `<aside class="panel" role="dialog" aria-modal="false" aria-labelledby="ptitle"><header><div><h2 id="ptitle">${PANEL.title}</h2><div class="muted" style="font-size:14px">${PANEL.sub}</div></div><button class="ibtn" data-act="close" style="margin-left:auto" aria-label="Fechar">${ic('close')}</button></header><div class="pbody" tabindex="0" aria-label="Conteúdo do painel">${PANEL.body}</div></aside>`;
}
function closePanel(){ PANEL=null; drawPanel(); if (ORIGIN && document.body.contains(ORIGIN)) ORIGIN.focus(); ORIGIN=null; }
const rowsHTML = rows => rows.map(r=>`<div class="row">${r}</div>`).join('');
const entries = (c, m) => { const n = 3+Math.round(c.avg/40)%9; const lastDay = m===12?DATA_UNTIL:28; return [...Array(n)].map((_,i)=>({d:Math.max(1,lastDay-Math.round(i*lastDay/n)), t: i%3?['Compra','Pagamento','Loja'][i%3]+' '+(i+1):'', v: val(c,2026,m)/n})); };
const PANELS = {
  'panel-disp': () => ['Disponível agora', `${eur0(DISP)} na conta principal`, rowsHTML([`<span class="nm">${ACCS[0].n} (conta principal)</span><span class="v">${eur(DISP)}</span>`]) + `<h3 style="font-size:15px;margin:16px 0 4px">Últimos movimentos</h3>` + rowsHTML([['15 dez','Supermercado',-62.4],['14 dez','Farmácia',-12.9],['12 dez','Restaurante',-48],['10 dez','Juros do depósito',47.3],['1 dez','Vencimento da Ana',1812]].map(r=>`<span class="muted" style="width:56px">${r[0]}</span><span class="nm">${r[1]}</span><span class="v ${r[2]>0?'pos':''}">${sgn(r[2])}</span>`)) + `<p class="cap" style="margin-top:8px">As datas aparecem quando as despesas e receitas as tiverem (registo com data ou extrato).</p><a class="btn sm" href="#contas/saldos">Ir para Contas</a>`],
  'panel-month': () => { const cs=[...CATS].sort((a,b)=>val(b,2026,12)-val(a,2026,12)); return ['Dezembro até agora', `${eur0(MONTH_SPENT)} · despesas registadas até 12 dez`, `<h3 style="font-size:15px;margin:4px 0">Por categoria</h3>`+rowsHTML(cs.map(c=>{const d=val(c,2026,12)-catToDate(c);return `<button class="rowbtn" data-act="panel-cell" data-n="${c.n}" data-m="12"><span class="nm">${c.n}</span><span class="v" style="width:90px">${eur0(val(c,2026,12))}</span><span class="v ${d>0.5?'neg':'pos'}" style="width:70px;font-size:13px">${sgn(Math.round(d),eur0)}</span></button>`;})) + `<h3 style="font-size:15px;margin:16px 0 4px">Últimas despesas</h3>` + rowsHTML([['12 dez','Restauração','Restaurante',48],['12 dez','Supermercados','Supermercado',71.2],['11 dez','Combustível','Bomba de gasolina',52],['9 dez','Farmácia','',12.9],['8 dez','Prendas','Loja online',39.9]].map(r=>`<span class="muted" style="width:56px">${r[0]}</span><span class="nm">${r[2]||'<span class="badge warn">sem descrição</span>'} <span class="muted" style="font-size:12px">${r[1]}</span></span><span class="v">${eur(r[3])}</span>`))]; },
  'panel-cat': (a) => { const c=CATS.find(x=>x.n===a.dataset.n); const av=avg12c(c); return [c.n, `Últimos 12 meses · habitual ${eur0(av)} por mês`, rowsHTML([...Array(12)].map((_,i)=>shiftYM(2026,12,-i)).map(([y,m])=>{const v=val(c,y,m);return `<button class="rowbtn" data-act="panel-cell" data-n="${c.n}" data-m="${m}" ${y!==2026?'disabled':''}><span class="nm">${ML[m-1]} ${y}${y===2026&&m===12?' (até 12 dez)':''}</span><span class="minibar" style="width:90px"><span style="width:${Math.min(100,v/(av*2)*100)}%;background:var(--color-chart-series-1)"></span></span><span class="v" style="width:96px">${eur(v)}</span></button>`;}))]; },
  'panel-cell': (a) => { const c=CATS.find(x=>x.n===a.dataset.n), m=+a.dataset.m; const es=entries(c,m); return [`${c.n} · ${ML[m-1]} de 2026`, `${eur(val(c,2026,m))} em ${es.length} despesas`, (STORAGE==='lim'?'':`<button class="btn sm primary" style="margin-bottom:8px">${ic('plus')}Adicionar despesa</button>`) + rowsHTML(es.map(x=>`<span class="muted" style="width:56px">${x.d} ${MS[m-1]}</span><span class="nm">${x.t||'<span class="badge warn">sem descrição</span>'}</span><span class="v">${eur(x.v)}</span><button class="ibtn" style="width:32px;height:32px" aria-label="Ações para esta despesa">${ic('more')}</button>`)) + `<p class="cap" style="margin-top:8px">Editar, mover para outro mês ou copiar: menu de cada despesa. Cada alteração tem um Desfazer.</p>`]; },
  'panel-monthof': (a) => { const m=+a.dataset.m; return [`${ML[m-1]} de 2026`, `Receitas ${eur0(incomeMonth(m))} · despesas ${eur0(monthTotal(2026,m))}`, rowsHTML([...CATS].sort((x,y)=>val(y,2026,m)-val(x,2026,m)).map(c=>`<button class="rowbtn" data-act="panel-cell" data-n="${c.n}" data-m="${m}"><span class="nm">${c.n}</span><span class="v">${eur(val(c,2026,m))}</span></button>`))]; },
  'panel-goal': (a) => { const g=GOALS.find(x=>x.n===a.dataset.n); return [g.n, `${eur0(g.have)} de ${eur0(g.goal)} · ${g.due?'até '+g.due:'sem prazo'}`, `<div class="status ${g.state==='atrasado'?'neg':'pos'}" style="margin-bottom:8px">${ic(stateIcon(g.state))}${g.state}</div><div class="minibar" style="height:12px;margin-bottom:12px"><span style="width:${g.have/g.goal*100}%;background:var(--color-primary)"></span></div>`+rowsHTML([['Falta',eur0(g.goal-g.have)],['Precisas por mês',g.need?eur0(g.need):'—'],['Estás a pôr (média de 6 meses)',eur0(g.pace)+' por mês'],['Medido em','Fundo de emergência e Depósito a prazo']].map(([k,v])=>`<span class="nm">${k}</span><span class="v">${v}</span>`))+`<div style="display:flex;gap:8px;margin-top:12px"><button class="btn sm">Editar objetivo</button><button class="btn sm ghost">Apagar</button></div>`]; },
  'panel-goal-new': () => ['Adicionar objetivo','', `<div class="field"><label for="gn">Nome</label><input id="gn"></div><div class="field"><label for="gv">Valor objetivo</label><input id="gv"></div><div class="field"><label for="gd">Prazo</label><select id="gd"><option>Sem prazo</option></select></div><button class="btn primary">Adicionar objetivo</button>`],
  'panel-acc': (a) => { const x=ACCS.find(q=>q.n===a.dataset.n); return [x.n, `${x.t} · ${x.bank}`, `<div style="display:flex;gap:16px;align-items:baseline;margin-bottom:8px"><span class="knum">${eur(x.s)}</span><span class="${x.d>=0?'pos':'neg'}">${sgn(x.d,eur0)} em 2026</span></div>`+rowsHTML([['Titulares', x.h.map(h=>PEOPLE.find(p=>p.ini===h).n).join(' e ')],['IBAN', x.iban?`PT50 •••• •••• •••• ${x.iban} <button class="btn sm ghost">Copiar</button>`:'—']].map(([k,v])=>`<span class="nm">${k}</span><span class="v">${v}</span>`))+`<p class="cap">IBAN e titulares: propostas de #184 e #185.</p><h3 style="font-size:15px;margin:12px 0 4px">Movimentos de 2026</h3>`+rowsHTML([...Array(10)].map((_,i)=>`<span class="muted" style="width:56px">${[28,30,31,30,31,30,31,31,30,31][i]} ${MS[11-i]}</span><span class="nm">${['Reforço','Rendimento','Reforço','Transferência'][i%4]}</span><span class="v">${sgn(50+i*37)}</span>`))+`<div style="display:flex;gap:8px;margin-top:12px"><button class="btn sm">Reforçar</button><button class="btn sm">Tirar dinheiro</button></div>`]; },
  'panel-liq': () => ['Tirar dinheiro de uma conta','', `<div class="field"><label for="la">Conta</label><select id="la">${ACCS.map(a=>`<option>${a.n}</option>`)}</select></div><div class="field"><label for="lv">Valor</label><input id="lv"></div><div class="field"><label for="ld">Data</label><input id="ld" value="16 dez 2026"></div><div class="field"><label for="lp">Para onde foi</label><input id="lp"></div><button class="btn primary">Registar</button>`],
  'panel-people': () => ['Receitas por pessoa', '2026, recebido e previsto', PEOPLE.map(p=>{ const net=[...Array(12)].reduce((s,_,i)=>s+incomeOf(p,i+1),0); return `<h3 style="font-size:15px;margin:12px 0 4px">${p.n}</h3>`+rowsHTML([['Bruto',eur0(p.gross*14)],['IRS descontado',`−${eur0(p.gross*14*.14)}`],['Segurança Social',`−${eur0(p.gross*14*.11)}`],['Líquido',eur0(net)]].map(([k,v])=>`<span class="nm">${k}</span><span class="v">${v}</span>`)); }).join('')],
  'panel-payslip': (a) => { const p=PEOPLE[+a.dataset.i], m=+a.dataset.m; return [`Vencimento de ${p.n} · ${ML[m-1]}`, 'Recibo contra a tabela', `<div class="field"><label for="pb">Bruto no recibo</label><input id="pb" value="${eur(p.gross)}"></div><div class="field"><label for="pi">IRS descontado no recibo</label><input id="pi" value="${eur(p.gross*.14)}"></div><button class="btn primary">Guardar acerto</button>`]; },
  'panel-setgroup': (a) => { const g=GROUPS.find(x=>x[0]===a.dataset.n); return [g[0], `${g[1].length} categorias`, rowsHTML(g[1].map(c=>`<span class="nm">${c[0]}</span><button class="btn sm ghost">Mudar o nome</button>`))+`<button class="btn sm" style="margin-top:8px">${ic('plus')}Nova categoria</button>`]; },
  'unnamed': () => [HDR==='H'?UNSORTED_LABEL:'Por arrumar', HDR==='H'?'Despesas e receitas sem descrição ou sem categoria, até hoje.':`${UNNAMED} despesas e receitas sem descrição ou categoria`, (HDR==='H'?'':`<a class="btn sm primary" href="#extrato" style="margin-bottom:8px">${ic('import')}Importar extrato</a>`)+rowsHTML([...Array(UNNAMED)].map((_,i)=>`<span class="muted" style="width:56px">${MS[11-i%12]}</span><span class="nm">${CATS[i%CATS.length].n}</span><span class="v">${eur(10+(i*31)%120)}</span>`))],
};

/* ============================ RENDER ============================ */
let ROUTE;
function render(focus){
  const prev = ROUTE; ROUTE = parse();
  if (ROUTE.detail && prev && !prev.detail && ROUTE.detail==='extrato') FROM = prev.p==='definicoes'?null:`${prev.p}/${prev.s}`;
  document.documentElement.classList.toggle('detail', !!ROUTE.detail);
  document.body.className = 'app' + (ROUTE.detail ? ' detail' : '');
  document.body.innerHTML = shell(ROUTE);
  if (document.querySelector('.pagebar.hC.two')) document.body.classList.add('hdr-C-two');
  if (ROUTE.detail) document.getElementById('main-content').insertAdjacentHTML('beforeend', DVIEWS[ROUTE.detail]());
  else document.getElementById('grid').innerHTML = (ROUTE.p==='definicoes' ? VIEWS.definicoes(ROUTE.s) : VIEWS[`${ROUTE.p}/${ROUTE.s}`]());
  layout();
  if (focus) { document.getElementById('h1').focus({preventScroll:true}); scrollTo(0,0); }
  try { parent.postMessage({route: location.hash.slice(1), answers: ANSWERS}, '*'); } catch {}
}
function layout(){
  document.querySelectorAll('[data-tt]').forEach(b=>{ if (UI['tt:'+b.dataset.tt]) { const body = b.closest('.card').querySelector('.cbody'); if (body) body.innerHTML = `<div class="plist" data-list="tt" data-t="${b.dataset.tt}"></div>`; } });
  document.querySelectorAll('[data-list]').forEach(renderList);
  document.querySelectorAll('[data-chart]').forEach(el=>{ el.innerHTML = CHARTS[el.dataset.chart](el, el.clientWidth, el.clientHeight); });
  drawPanel();
}
addEventListener('keydown', e=>{
  if (e.key==='Escape' && UI['hdr:menu']) { e.preventDefault(); UI['hdr:menu']=false; render(); document.querySelector('.split-t')?.focus(); return; }
  if (e.key==='Escape' && PANEL) { e.preventDefault(); closePanel(); }
  if ((e.key==='Enter'||e.key===' ') && e.target.matches('[role=button]:not(button)')) { e.preventDefault(); e.target.click(); }
});
addEventListener('hashchange', ()=>{ PANEL=null; ORIGIN=null; UI['hdr:menu']=false; render(true); });
let rz; addEventListener('resize', ()=>{ clearTimeout(rz); rz=setTimeout(layout, 60); });
document.addEventListener('mousemove', e=>{ const t = e.target.closest && e.target.closest('[data-tip]'); let tip = document.getElementById('tip'); if(!tip){ tip=document.createElement('div'); tip.id='tip'; tip.className='tip'; tip.setAttribute('role','tooltip'); document.documentElement.appendChild(tip);} if(t){ tip.textContent=t.dataset.tip; tip.style.display='block'; tip.style.position='fixed'; tip.style.left=Math.min(e.clientX+14, innerWidth-tip.offsetWidth-8)+'px'; tip.style.top=Math.min(e.clientY+16, innerHeight-40)+'px'; } else tip.style.display='none'; });
document.addEventListener('click', e=>{
  if (UI['hdr:menu'] && !e.target.closest('.split')) { UI['hdr:menu']=false; document.querySelector('.split .menu')?.remove(); document.querySelector('.split-t')?.setAttribute('aria-expanded','false'); }
  const pg = e.target.closest('[data-pg]'); if (pg){ UI[pg.dataset.pg]=(UI[pg.dataset.pg]||0)+(+pg.dataset.d); layout(); return; }
  const tt = e.target.closest('[data-tt]'); if (tt){ UI['tt:'+tt.dataset.tt]=!UI['tt:'+tt.dataset.tt]; render(); return; }
  const a = e.target.closest('[data-act]'); if (!a) return; const act = a.dataset.act;
  const R = () => render();
  if (act==='hdr-menu'){ UI['hdr:menu']=!UI['hdr:menu']; R(); const t=document.querySelector('.split-t'); t&&t.focus(); if (UI['hdr:menu']) document.querySelector('.menu [role=menuitem]').focus(); return; }
  if (act==='skip'){ e.preventDefault(); document.getElementById('main-content').focus(); return; }
  if (act==='back' && FROM===null && history.length>1 && ROUTE.detail && !DETAILS[ROUTE.detail].parent){ /* plain link */ }
  if (act==='close') return closePanel();
  if (PANELS[act]) { e.preventDefault(); const [t,s,b] = PANELS[act](a); return openPanel(a, t, s, b); }
  if (act==='ex-prev'){ UI['ex:m']--; return R(); } if (act==='ex-next'){ UI['ex:m']++; return R(); }
  if (act==='ex-view'){ UI['ex:view']=a.dataset.v; return R(); }
  if (act==='ex-off'){ UI['ex:off']=Math.max(0,(UI['ex:off']??0)+(+a.dataset.d)); return layout(); }
  if (act==='ano-view'){ UI['ano:view']=a.dataset.v; return R(); }
  if (act==='pc-per'){ UI['pc:per']=a.dataset.v; return R(); }
  if (act==='vc-p'){ UI['vc:p']=+a.dataset.i; return R(); }
  if (act==='st-go'){ UI['st:step']=+a.dataset.s; R(); scrollTo(0,0); return; }
  if (act==='sw'){ a.setAttribute('aria-checked', a.getAttribute('aria-checked')!=='true'); return; }
  if (act==='add'){ const types = ROUTE.p==='dashboard' ? ['Despesa','Vencimento','Outra receita','Evento'] : ROUTE.p==='receitas' ? ['Vencimento','Outra receita'] : ['Despesa'];
    openPanel(a, ADD[ROUTE.p], '', `${types.length>1?`<div class="field"><span style="font-weight:700;font-size:14px">Tipo</span><span class="seg" role="group" aria-label="Tipo">${types.map((t,i)=>`<button aria-pressed="${i===0}">${t}</button>`).join('')}</span></div>`:''}<div class="field"><label for="av">Valor</label><input id="av" style="font-size:32px;height:64px" value="0,00 €"></div><div class="field"><label for="ad">Data</label><input id="ad" value="16 dez 2026"><span class="hint">Nova: cada despesa e receita passa a ter data.</span></div><div class="field"><label for="ac">Categoria</label><select id="ac"><option>Supermercados</option></select></div><div class="field"><label for="an">Descrição (opcional)</label><input id="an"></div><button class="btn primary">Adicionar</button>${ROUTE.p==='dashboard'?`<p class="cap" style="margin-top:12px">Tens o extrato do banco? <a href="#extrato">Importar extrato</a></p>`:''}`); return; }
  if (act==='indicator'){ openPanel(a, 'Casa Silva', 'Ana e Bruno', `<div class="row"><span class="nm"><b>${STORAGE==='ext'?'Alterado fora da app':STORAGE==='lim'?'Modo limitado':'Guardado'}</b></span></div><p class="muted" style="font-size:14px">Lido às 14:05. A app volta a ler o ficheiro quando voltas a esta janela e a cada 5 minutos.</p><p class="cap">Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Pé-de-meia.</p>`); return; }
});
document.documentElement.dataset.theme && 0;
render();
