function harness(){
  document.body.className = 'harness';
  const VPS = [
    ['1280×650','Mínimo garantido. Portátil 1366×768 com barra de tarefas, ou 1280×800 (macOS) com barras do browser'],
    ['1366×657','Portátil Windows 1366×768 + barra de tarefas + Chrome'],
    ['1536×730','Portátil 1920×1080 a 125% (Windows)'],
    ['1440×790','Portátil 1440×900 (macOS) + barra de menus + Chrome'],
    ['1920×960','Monitor Full HD a 100% (o ecrã de casa típico)'],
    ['2560×1300','Monitor QHD a 100%'],
    ['1100×700','Fora da garantia: janela estreita (a página pode fazer scroll vertical)'],
  ];
  const TASKS = [
    ['A. Olhar (de pé a 1,5 m, depois sentado; ≤ 10 s, sem rato)', [
      ['O1','Quanto dinheiro há disponível agora?','O1'],['O2','Este mês, estão a gastar mais, menos ou o mesmo do que é costume?','O2'],
      ['O3','Já entrou todo o dinheiro esperado este mês?','O3'],['O4','Estes números estão atualizados até quando?','O4'],
      ['O5','Qual dos objetivos está mais atrasado?','O5'],['O6','Em que gastaram mais do que o costume?','O6'],
      ['O7','Repetir O1 e O2 com o tema escuro e luz baixa, e numa janela a meio ecrã','—']]],
    ['B. Ver mais e voltar', [
      ['D1','Mostra-me em que categorias foi o gasto deste mês.','Visão geral › «Ver categorias e últimas despesas» (painel lateral)'],
      ['D2','Agora volta ao ecrã de antes.','Fechar, Esc; o foco volta ao botão de origem'],
      ['D3','Vê como evoluiu o património nos últimos anos.','Património › «Ver evolução» (página de detalhe, com scroll)'],
      ['D4','Volta ao ecrã principal.','Voltar do browser ou «‹ Visão geral»'],
      ['D5','Só teclado: abre o detalhe de um objetivo e fecha-o.','Tab até ao nome do objetivo, Enter, Esc'],
      ['D6','Com o painel aberto: quanto há disponível agora?','O Disponível fica à esquerda, visível']]],
    ['C. Trabalho (sentado)', [
      ['T1','Muda o valor de Restauração de março.','Despesas › Mês a mês › ‹ até março › Restauração (painel)'],
      ['T2','Que categoria subiu mais este ano face ao ano passado?','Despesas › Por categoria › Ano até hoje (1.ª linha)'],
      ['T3','Mostra-me o movimento do extrato que ainda falta confirmar.','Importar extrato › Rever › «Por adicionar»'],
      ['T4','Quantos meses aguentam sem rendimentos?','Visão geral › Autonomia, ou Planear › Autonomia'],
      ['T5','Vai ver as despesas do mês passado.','Despesas › Mês a mês › ‹']]],
  ];
  let answers = {};
  let st = {vp:'1366×657', theme:'light', storage:'ok', hdr:'H', route:'dashboard/geral', fit:true, tasks:false};
  document.body.innerHTML = `
  <div class="hbar" role="toolbar" aria-label="Controlos da maqueta (não fazem parte do produto)">
    <b>Maqueta DW-11 · painel sem scroll · v2</b>
    <div class="grp" id="vps" aria-label="Janela do browser">${VPS.map(([v,d])=>`<button data-vp="${v}" title="${d}">${v}</button>`).join('')}</div>
    <div class="grp">Tema <button data-th="light">Claro</button><button data-th="dark">Escuro</button><button data-th="system">Sistema</button></div>
    <div class="grp">Pasta <select id="stor"><option value="ok">Guardado</option><option value="ext">Alterado fora da app (#74)</option><option value="lim">Modo limitado (Safari/Firefox)</option></select></div>
    <div class="grp" id="hdrs" aria-label="Cabeçalho da página (opções para o dono)">Cabeçalho <button data-hdr="H" title="H · Escolha do dono: ano ao centro, importar e classificar na barra">H</button><button data-hdr="A" title="A · Cada controlo junto do seu contexto">A</button><button data-hdr="B" title="B · Ferramentas da página a seguir às secções">B</button><button data-hdr="C" title="C · Duas linhas">C</button></div>
    <div class="grp"><label><input type="checkbox" id="fit" checked> Ajustar à janela</label></div>
    <button id="tasksBtn" aria-pressed="false">Tarefas do teste</button>
    <a id="solo" href="#" target="_blank" style="color:#AB9CFF">Abrir só a app</a>
  </div>
  <div class="hstage" id="stage"><iframe class="hframe" id="fr" title="Maqueta da app"></iframe><div class="hnote" id="note"></div><div class="hpanel" id="tasks" hidden></div></div>`;
  const fr = document.getElementById('fr'), stage = document.getElementById('stage');
  const url = () => `${location.pathname}?app&theme=${st.theme}&storage=${st.storage}&hdr=${st.hdr}#${st.route}`;
  function load(){ fr.src = url(); document.getElementById('solo').href = url(); }
  function size(){
    const [w,h] = st.vp.split('×').map(Number);
    fr.style.width = w+'px'; fr.style.height = h+'px';
    const r = stage.getBoundingClientRect(); const avail = r.width - (st.tasks?420:0);
    const s = st.fit ? Math.min(1,(avail-24)/w,(r.height-24)/h) : 1;
    fr.style.transform = `scale(${s})`; stage.style.paddingRight = st.tasks ? '420px' : '0';
    document.querySelectorAll('[data-vp]').forEach(b=>b.setAttribute('aria-pressed', b.dataset.vp===st.vp));
    document.querySelectorAll('[data-th]').forEach(b=>b.setAttribute('aria-pressed', b.dataset.th===st.theme));
    document.querySelectorAll('[data-hdr]').forEach(b=>b.setAttribute('aria-pressed', b.dataset.hdr===st.hdr));
    document.getElementById('note').textContent = `${st.vp} · ${VPS.find(v=>v[0]===st.vp)[1]} · escala ${Math.round(s*100)}%`;
  }
  function drawTasks(){
    const el = document.getElementById('tasks'); el.hidden = !st.tasks; document.getElementById('tasksBtn').setAttribute('aria-pressed', st.tasks);
    el.innerHTML = `<p>Protocolo de <b>investigacao.md</b> §4.3. Valores sintéticos: não escrever números nas notas. Resposta certa a verde.</p>` + TASKS.map(([g,ts])=>`<h3>${g}</h3><table>${ts.map(([id,q,a])=>`<tr><td><label><input type="checkbox"> ${id}</label></td><td>«${q}»<br><span class="ans">${answers[a]||a}</span></td></tr>`).join('')}</table>`).join('') + `<h3>Critérios</h3><p>Bloco P1 aceite só se todas as pessoas acertarem no tempo. D1 a D4 sem ajuda por todas. Se ≥ 2 pessoas rodarem a roda do rato numa página principal, anotar o que procuravam.</p>`;
  }
  document.getElementById('vps').onclick = e => { const v = e.target.dataset.vp; if(v){ st.vp=v; size(); } };
  document.querySelectorAll('[data-th]').forEach(b=>b.onclick=()=>{ st.theme=b.dataset.th; size(); load(); });
  document.querySelectorAll('[data-hdr]').forEach(b=>b.onclick=()=>{ st.hdr=b.dataset.hdr; size(); load(); });
  document.getElementById('stor').onchange = e => { st.storage=e.target.value; load(); };
  document.getElementById('fit').onchange = e => { st.fit=e.target.checked; size(); };
  document.getElementById('tasksBtn').onclick = () => { st.tasks=!st.tasks; drawTasks(); size(); };
  addEventListener('message', e => { if (e.data && e.data.route) { st.route = e.data.route; document.getElementById('solo').href = url(); } if (e.data && e.data.answers) { answers = e.data.answers; if (st.tasks) drawTasks(); } });
  addEventListener('resize', size);
  size(); load(); drawTasks();
}
