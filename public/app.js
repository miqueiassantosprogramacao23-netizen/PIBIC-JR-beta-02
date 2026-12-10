const state = {
  sessionId: null,
  history: [],
  themes: []
};

const els = {
  statusPills: document.getElementById('statusPills'),
  tabs: document.querySelectorAll('.tab-btn'),
  panels: document.querySelectorAll('.tab-panel'),
  studentName: document.getElementById('studentName'),
  stageSelect: document.getElementById('stageSelect'),
  providerSelect: document.getElementById('providerSelect'),
  themeSelect: document.getElementById('themeSelect'),
  customTheme: document.getElementById('customTheme'),
  essayInput: document.getElementById('essayInput'),
  questionInput: document.getElementById('questionInput'),
  sheetsToggle: document.getElementById('sheetsToggle'),
  wordCounter: document.getElementById('wordCounter'),
  lineCounter: document.getElementById('lineCounter'),
  clearBtn: document.getElementById('clearBtn'),
  analyzeBtn: document.getElementById('analyzeBtn'),
  formNotice: document.getElementById('formNotice'),
  metaBadge: document.getElementById('metaBadge'),
  feedbackBox: document.getElementById('feedbackBox'),
  totalScoreBadge: document.getElementById('totalScoreBadge'),
  competenciesBox: document.getElementById('competenciesBox'),
  c5Checklist: document.getElementById('c5Checklist'),
  errorsBox: document.getElementById('errorsBox'),
  matrizContainer: document.getElementById('matrizContainer'),
  repertoriosContainer: document.getElementById('repertoriosContainer'),
  exemplosContainer: document.getElementById('exemplosContainer'),
  refreshDashboardBtn: document.getElementById('refreshDashboardBtn'),
  testWebhookBtn: document.getElementById('testWebhookBtn'),
  dashboardNotice: document.getElementById('dashboardNotice'),
  dashboardSummary: document.getElementById('dashboardSummary'),
  topErrorsList: document.getElementById('topErrorsList'),
  recentEvaluationsList: document.getElementById('recentEvaluationsList')
};

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function updateCounters() {
  const text = els.essayInput.value.trim();
  const words = text ? text.split(/\s+/).length : 0;
  const lines = text ? Math.max(text.split(/\r?\n/).length, Math.ceil(words / 10)) : 0;
  els.wordCounter.textContent = `${words} palavras`;
  els.lineCounter.textContent = `${lines} / 30 linhas`;
}

function showNotice(element, message) {
  if (!message) {
    element.classList.add('hidden');
    element.textContent = '';
    return;
  }
  element.textContent = message;
  element.classList.remove('hidden');
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || `Erro HTTP ${response.status}`);
  }
  return data;
}

async function loadHealthAndProviders() {
  try {
    const health = await fetchJson('/api/health');
    const pills = [];

    const activeProvider = health.ai?.providers?.find((p) => p.id === health.ai.activeProvider);
    pills.push(
      `<span class="pill ${activeProvider?.configured ? 'pill-ok' : 'pill-warn'}">IA padrão: ${escapeHtml(health.ai.activeProvider.toUpperCase())} ${activeProvider?.configured ? 'OK' : '(sem chave)'}</span>`
    );
    const dbLabel = (health.database?.engine || 'banco').toUpperCase();
    pills.push(
      `<span class="pill ${health.database.connected ? 'pill-ok' : 'pill-warn'}">${escapeHtml(dbLabel)}: ${health.database.connected ? 'Conectado' : 'Offline'}</span>`
    );
    pills.push(
      `<span class="pill ${health.webhook.configured ? 'pill-ok' : 'pill-muted'}">Sheets Webhook: ${health.webhook.configured ? 'Ativo' : 'Opcional'}</span>`
    );
    els.statusPills.innerHTML = pills.join('');

    if (Array.isArray(health.ai?.providers)) {
      els.providerSelect.innerHTML = health.ai.providers
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}" ${p.isDefault ? 'selected' : ''}>${escapeHtml(p.label)} ${p.configured ? '' : '(configurar .env)'}</option>`
        )
        .join('');
    }
  } catch {
    els.statusPills.innerHTML = '<span class="pill pill-danger">API offline</span>';
  }
}

async function loadThemes() {
  try {
    const data = await fetchJson('/api/knowledge/temas');
    state.themes = data.themes || [];
    const options = ['<option value="">Tema personalizado (digitar ao lado)</option>'];
    for (const t of state.themes) {
      const year = t.ano_referencia ? `(${t.ano_referencia}) ` : '';
      options.push(`<option value="${escapeHtml(t.id)}">${escapeHtml(year + t.titulo)}</option>`);
    }
    els.themeSelect.innerHTML = options.join('');
    if (state.themes[0]) {
      els.themeSelect.value = String(state.themes[0].id);
      els.customTheme.value = state.themes[0].titulo;
    }
  } catch {
    // Mantém opção personalizada
  }
}

function renderTutorResult(data) {
  const fb = data.feedback_aluno;
  const ms = data.metricas_sistema;

  els.metaBadge.className = 'pill pill-ok';
  els.metaBadge.textContent = `${data.provider.toUpperCase()} • ${data.latencyMs} ms`;

  const questionsHtml = (fb.perguntas_socraticas || [])
    .map((q) => `<li>${escapeHtml(q)}</li>`)
    .join('');

  els.feedbackBox.className = 'feedback-block';
  els.feedbackBox.innerHTML = `
    <div class="feedback-highlight"><strong>Acerto identificado:</strong> ${escapeHtml(fb.elogio_pontual)}</div>
    <div><strong>Diagnóstico (${escapeHtml(fb.foco_prioritario)}):</strong> ${escapeHtml(fb.diagnostico_resumido)}</div>
    <div>
      <strong>Perguntas para guiar sua revisão:</strong>
      <ol class="questions-list">${questionsHtml}</ol>
    </div>
    <div class="next-step"><strong>Próximo passo prático:</strong> ${escapeHtml(fb.proximo_passo)}</div>
  `;

  els.totalScoreBadge.textContent = ms.risco_nota_zero
    ? 'RISCO ZERO'
    : `${ms.nota_total} / 1000`;

  const comps = [
    ['C1 Norma Culta', ms.nota_c1],
    ['C2 Tema e Repertório', ms.nota_c2],
    ['C3 Projeto de Texto', ms.nota_c3],
    ['C4 Coesão', ms.nota_c4],
    ['C5 Intervenção', ms.nota_c5]
  ];
  els.competenciesBox.innerHTML = comps
    .map(
      ([label, score]) =>
        `<div class="comp-item"><span>${escapeHtml(label)}</span><strong>${escapeHtml(score)} / 200</strong></div>`
    )
    .join('');

  const c5 = ms.elementos_c5_presentes || {};
  const c5Labels = [
    ['Agente', c5.agente],
    ['Ação', c5.acao],
    ['Meio/Modo', c5.meio],
    ['Efeito', c5.efeito],
    ['Detalhamento', c5.detalhamento]
  ];
  els.c5Checklist.classList.remove('hidden');
  els.c5Checklist.innerHTML = c5Labels
    .map(
      ([name, ok]) =>
        `<span class="pill ${ok ? 'pill-ok' : 'pill-warn'}">C5 ${escapeHtml(name)}: ${ok ? 'OK' : 'Falta'}</span>`
    )
    .join('') + `<span class="pill pill-muted">Operadores C4: ${escapeHtml(ms.operadores_interparagrafos)}</span>`;

  if (Array.isArray(ms.erros_categorizados) && ms.erros_categorizados.length > 0) {
    els.errorsBox.innerHTML = ms.erros_categorizados
      .map(
        (err) =>
          `<div class="error-tag"><strong>[${escapeHtml(err.competencia)} • ${escapeHtml(err.codigo_erro)}]</strong> ${escapeHtml(err.descricao)}</div>`
      )
      .join('');
  } else {
    els.errorsBox.innerHTML = '<span class="pill pill-ok">Nenhum erro estrutural crítico apontado nesta etapa.</span>';
  }

  if (data.persistence?.warning) {
    showNotice(els.formNotice, data.persistence.warning);
  }
}

async function handleAnalyze() {
  const essayText = els.essayInput.value.trim();
  const question = els.questionInput.value.trim();
  if (!essayText && !question) {
    showNotice(els.formNotice, 'Escreva um trecho da redação ou faça uma pergunta antes de enviar.');
    return;
  }

  showNotice(els.formNotice, '');
  els.analyzeBtn.disabled = true;
  els.analyzeBtn.textContent = 'Analisando...';

  try {
    const payload = {
      sessionId: state.sessionId,
      studentName: els.studentName.value.trim() || 'Estudante',
      themeId: els.themeSelect.value ? Number(els.themeSelect.value) : null,
      tema: els.customTheme.value.trim(),
      etapa: els.stageSelect.value,
      essayText,
      question,
      provider: els.providerSelect.value,
      recordToSheets: els.sheetsToggle.checked,
      history: state.history
    };

    const data = await fetchJson('/api/tutor/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    state.sessionId = data.sessionId;
    state.history.push(
      { role: 'user', content: question || essayText.slice(0, 400) },
      { role: 'assistant', content: data.feedback_aluno.diagnostico_resumido }
    );
    renderTutorResult(data);
  } catch (error) {
    showNotice(els.formNotice, error.message);
  } finally {
    els.analyzeBtn.disabled = false;
    els.analyzeBtn.textContent = 'Analisar com Tutor';
  }
}

async function loadLibrary() {
  try {
    const [matriz, rep, conectivos, exemplos] = await Promise.all([
      fetchJson('/api/knowledge/matriz'),
      fetchJson('/api/knowledge/repertorios'),
      fetchJson('/api/knowledge/conectivos'),
      fetchJson('/api/knowledge/exemplos')
    ]);

    els.matrizContainer.innerHTML =
      matriz.competencias
        .map(
          (c) => `
        <div class="kb-item">
          <strong>${escapeHtml(c.id)} — ${escapeHtml(c.nome)}</strong>
          <div>Nota 200: ${escapeHtml(c.criterio_200)}</div>
        </div>`
        )
        .join('') +
      `<div class="kb-item"><strong>Causas de Nota Zero:</strong> ${matriz.causas_nota_zero.map((z) => escapeHtml(z.nome)).join(' • ')}</div>`;

    els.repertoriosContainer.innerHTML =
      rep.eixos
        .map(
          (eixo) => `
        <div class="kb-item">
          <strong>${escapeHtml(eixo.eixo)}</strong>
          <div>${eixo.repertorios.map((r) => `${escapeHtml(r.fonte)} (${escapeHtml(r.ideia_central)})`).join('<br/>')}</div>
        </div>`
        )
        .join('') +
      `<div class="kb-item"><strong>Conectivos Interparágrafos C4:</strong> ${escapeHtml(conectivos.interparagrafos.desenvolvimento_2_adicao.join(', '))} | Conclusão: ${escapeHtml(conectivos.interparagrafos.conclusao.join(', '))}</div>`;

    els.exemplosContainer.innerHTML = exemplos.redacoes
      .map(
        (ex) => `
      <div class="essay-sample">
        <h3>ENEM ${escapeHtml(ex.ano)} — ${escapeHtml(ex.tema)} (Nota ${escapeHtml(ex.nota)})</h3>
        <p class="pill pill-muted">${escapeHtml(ex.autora)}</p>
        <pre>${escapeHtml(ex.texto_completo)}</pre>
        <div><strong>Por que tirou 1000:</strong>
          Intro: ${escapeHtml(ex.dissecacao.introducao)} |
          D1: ${escapeHtml(ex.dissecacao.desenvolvimento_1)} |
          D2: ${escapeHtml(ex.dissecacao.desenvolvimento_2)} |
          Conclusão: ${escapeHtml(ex.dissecacao.conclusao)}
        </div>
      </div>`
      )
      .join('');
  } catch (error) {
    els.matrizContainer.textContent = `Erro ao carregar biblioteca: ${error.message}`;
  }
}

async function loadDashboard() {
  try {
    const data = await fetchJson('/api/metrics/dashboard');
    showNotice(els.dashboardNotice, data.connected ? '' : data.error);

    const s = data.summary || {};
    const kpis = [
      ['Avaliações', s.total_avaliacoes ?? 0],
      ['Média Geral', s.media_geral ?? 0],
      ['Média C1', s.media_c1 ?? 0],
      ['Média C2', s.media_c2 ?? 0],
      ['Média C3', s.media_c3 ?? 0],
      ['Média C4', s.media_c4 ?? 0],
      ['Média C5', s.media_c5 ?? 0],
      ['Latência Média', `${s.latencia_media_ms ?? 0} ms`]
    ];
    els.dashboardSummary.innerHTML = kpis
      .map(([label, val]) => `<div class="kpi-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(val)}</strong></div>`)
      .join('');

    els.topErrorsList.innerHTML = (data.topErros || []).length
      ? data.topErros
          .map(
            (e) =>
              `<div class="kb-item"><strong>[${escapeHtml(e.competencia)}] ${escapeHtml(e.codigo_erro)}</strong> — ${escapeHtml(e.ocorrencias)} ocorrência(s)</div>`
          )
          .join('')
      : '<p class="feedback-empty">Sem erros registrados ainda.</p>';

    els.recentEvaluationsList.innerHTML = (data.recent || []).length
      ? `<div class="table-wrap"><table>
          <thead><tr><th>Aluno</th><th>Tema</th><th>IA</th><th>Total</th><th>Latência</th></tr></thead>
          <tbody>${data.recent
            .map(
              (r) =>
                `<tr><td>${escapeHtml(r.student_name)}</td><td>${escapeHtml(r.tema)}</td><td>${escapeHtml(r.ai_provider)}</td><td><strong>${escapeHtml(r.nota_total)}</strong></td><td>${escapeHtml(r.latency_ms)} ms</td></tr>`
            )
            .join('')}</tbody>
        </table></div>`
      : '<p class="feedback-empty">Nenhuma avaliação gravada ainda.</p>';
  } catch (error) {
    showNotice(els.dashboardNotice, error.message);
  }
}

async function handleTestWebhook() {
  els.testWebhookBtn.disabled = true;
  els.testWebhookBtn.textContent = 'Testando...';
  try {
    const res = await fetch('/api/metrics/test-webhook', { method: 'POST' });
    const data = await res.json();
    if (res.ok && data.status === 'sent') {
      showNotice(els.dashboardNotice, 'Sucesso! Linha de teste gravada na aba Avaliacoes da sua planilha Google Sheets.');
    } else {
      showNotice(els.dashboardNotice, data.reason || data.error || 'Falha ao enviar para o Google Sheets.');
    }
  } catch (error) {
    showNotice(els.dashboardNotice, error.message);
  } finally {
    els.testWebhookBtn.disabled = false;
    els.testWebhookBtn.textContent = 'Testar Webhook Sheets';
  }
}

// Navegação de abas
els.tabs.forEach((btn) => {
  btn.addEventListener('click', () => {
    els.tabs.forEach((b) => b.classList.remove('active'));
    els.panels.forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    if (btn.dataset.tab === 'dashboard') {
      loadDashboard();
    }
  });
});

els.themeSelect.addEventListener('change', () => {
  const selected = state.themes.find((t) => String(t.id) === els.themeSelect.value);
  if (selected) {
    els.customTheme.value = selected.titulo;
  }
});

els.essayInput.addEventListener('input', updateCounters);
els.clearBtn.addEventListener('click', () => {
  els.essayInput.value = '';
  els.questionInput.value = '';
  updateCounters();
  showNotice(els.formNotice, '');
});
els.analyzeBtn.addEventListener('click', handleAnalyze);
els.refreshDashboardBtn.addEventListener('click', loadDashboard);
els.testWebhookBtn.addEventListener('click', handleTestWebhook);

// Inicialização
updateCounters();
loadHealthAndProviders();
loadThemes();
loadLibrary();
