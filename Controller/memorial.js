// Memorial de cálculo: leitura e comparação com os campos do certificado.
//
// Suporta os dois modelos de memorial:
//   ANTIGO — "Composite Design Assessment" (Design Lifetime:, Defect Location:, Internal Design Pressure: ... barg)
//   NOVO   — modelo ISO 24817 2026 (Repair design lifetime, Cause of defect, Maximum repair design pressure ... kPa)
//
// Ao anexar o memorial (etapa 6):
//   1. PREENCHE (os campos continuam editáveis): vida útil, garantia (corrosão interna = 1 ano, externa = 5 anos)
//      e pressão/temperatura de projeto e de operação (estas só se o campo estiver vazio ou ainda "automático");
//   2. MOSTRA embaixo de cada campo o valor do cálculo, p.ex. "cálculo: 101 kPa", com ✓ se confere e ⚠ se diverge.
// É só informação: nada bloqueia a digitação nem a geração do book.

const _n = s => parseFloat(String(s).replace(',', '.'));

// ── Leitura ────────────────────────────────────────────────────────────────

async function extrairDadosMemorial(buffer) {
  if (!window.pdfjsLib) return null;
  const doc = await pdfjsLib.getDocument({ data: _toU8(buffer) }).promise;
  let texto = '';
  for (let i = 1; i <= Math.min(doc.numPages, 40); i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    texto += ' ' + tc.items.map(x => x.str).join(' ');
  }
  texto = texto.replace(/\s+/g, ' ').trim();
  if (texto.length < 50) return { semTexto: true };
  return interpretarMemorial(texto);
}

// Recebe o texto do memorial (já normalizado) e devolve os dados. Campos não encontrados ficam null.
//   pProjKpa / pOperKpa: pressões em kPa | tProj / tOper: °C | vida: anos | local: 'internal'|'external'
function interpretarMemorial(texto) {
  const r = { semTexto: false, modelo: null, texto, vida: null, local: null, garantia: null, pProjKpa: null, pOperKpa: null, tProj: null, tOper: null, furo: null, tipoDefeito: null, cliente: null, sistema: null };
  const achar = (...res) => { for (const re of res) { const m = texto.match(re); if (m) return m; } return null; };
  const NUM = '(\\d+(?:[.,]\\d+)?)', NEG = '(-?\\d+(?:[.,]\\d+)?)';
  let m;

  r.modelo = /Cause\s+of\s+defect|Maximum\s+repair\s+design/i.test(texto) ? 'novo'
           : /Composite\s+Design\s+Assessment|Design\s+Lifetime/i.test(texto) ? 'antigo' : null;

  // vida útil
  if ((m = achar(new RegExp('Repair\\s+design\\s+lifetime\\s+(?:t\\s*life\\s+)?' + NUM + '\\s*years?', 'i'),
                 new RegExp('Selected\\s+lifetime\\s+' + NUM + '\\s*years?', 'i'),
                 new RegExp('Design\\s+Lifetime\\s*:\\s*' + NUM, 'i'),
                 new RegExp('Design\\s+Lifetime\\s+Considered\\s+t\\s*lifetime\\s+' + NUM, 'i')))) r.vida = String(_n(m[1]));

  // local da corrosão -> garantia
  if ((m = achar(/Cause\s+of\s+defect\s+(Internal|External)\b/i, /Defect\s+Location\s*:\s*(External|Internal)/i))) {
    r.local = m[1].toLowerCase();
    r.garantia = r.local === 'internal' ? '1' : '5';
  }

  // pressão de projeto (kPa): NOVO "... p 0.10 Nmm-2 101.0 kPa" | ANTIGO "Internal Design Pressure: P 1,0 barg"
  if ((m = texto.match(new RegExp('Maximum\\s+repair\\s+design\\s+pressure(?:\\s*\\(internal\\))?\\s+(?:p\\s+)?' + NUM + '\\s*N\\s*mm\\s*-?\\s*2?\\s*(?:' + NUM + '\\s*kPa)?', 'i')))) {
    r.pProjKpa = m[2] ? _n(m[2]) : _n(m[1]) * 1000;
  } else if ((m = achar(new RegExp('Internal\\s+Design\\s+Pressure\\s*:\\s*P\\s+' + NUM + '\\s*barg', 'i'),
                        new RegExp('Design\\s+Pressure\\s*\\(Internal\\)\\s*:\\s*' + NUM, 'i'),
                        new RegExp('(?<!Minimum\\s)(?<!External\\s)(?<!Internal\\s)\\bDesign\\s+Pressure\\s*:\\s*' + NUM, 'i')))) {
    r.pProjKpa = _n(m[1]) * 100;
  }

  // pressão de operação (kPa): NOVO "System internal operating pressure p op 0.10 Nmm-2" | ANTIGO "Operating Pressure: 1,0"
  if ((m = texto.match(new RegExp('System\\s+internal\\s+operating\\s+pressure\\s+(?:p\\s*op\\s+)?' + NUM + '\\s*N\\s*mm', 'i')))) {
    r.pOperKpa = _n(m[1]) * 1000;
  } else if ((m = texto.match(new RegExp('(?<!Minimum\\s)(?<!Maximum\\s)\\bOperating\\s+Pressure\\s*:\\s*' + NUM, 'i')))) {
    r.pOperKpa = _n(m[1]) * 100;
  }

  // temperatura de projeto (°C)
  if ((m = achar(new RegExp('Maximum\\s+repair\\s+design\\s+temperature\\s+(?:T\\s+)?' + NEG + '\\s*°?\\s*C', 'i'),
                 new RegExp('Maximum\\s+design\\s+temperature\\s+(?:T\\s+)?' + NEG + '\\s*°?\\s*C', 'i'),
                 new RegExp('(?<!Minimum\\s)Design\\s+Temperature\\s*:\\s*(?:T\\s*d\\s+)?' + NEG, 'i')))) r.tProj = _n(m[1]);

  // temperatura de operação (°C) — só no modelo NOVO tem rótulo inequívoco
  if ((m = texto.match(new RegExp('System\\s+operating\\s+temperature\\s+(?:T\\s*op\\s+)?' + NEG + '\\s*°?\\s*C', 'i')))) r.tOper = _n(m[1]);

  // furo na linha (defeito passante): NOVO "Defect type Perforation/leak Minimum remaining wall..." | ANTIGO "Perforation/Leak Defect Location: ..."
  if ((m = texto.match(/Defect\s+type\s+(?!considered)(.{3,40}?)\s+Minimum\s+remaining\s+wall/i))) {
    r.tipoDefeito = m[1].trim();
    r.furo = /perforation|leak/i.test(m[1]) ? 'SIM' : 'NAO';
  } else if (/Perforation\s*\/\s*Leak/i.test(texto)) {
    r.tipoDefeito = 'Perforation/Leak';
    r.furo = 'SIM';
  }

  // cliente + plataforma: ANTIGO "Operator: Petrobras Site: Location: P-52 Unit:" | NOVO "Operator Petrobras ... Location P-74"
  const PARA = String.raw`(?=\s+(?:Site|Location|Unit|Equipment|Engineering|Routing|Project|Client|Date|Document|Prepared|Revision|Line|Tag|Asset|Operator)\b|\s*$)`;
  const op  = texto.match(new RegExp(String.raw`\bOperator\s*:?\s+(?!Site\b|Location\b)(.{2,40}?)` + PARA, 'i'));
  const loc = texto.match(new RegExp(String.raw`\bLocation\s*:?\s+(?!Unit\b|Equipment\b)(.{1,30}?)` + PARA, 'i'));
  if (op && loc) r.cliente = op[1].trim() + ' ' + loc[1].trim();
  else {
    // NOVO (capa): rótulos "Prepared for: Location: Subject: Component ID: TEAM reference:" e, depois do histórico de revisões
    // (que termina numa data), os valores na mesma ordem: "Petrobras P-75 8104-26-0092 3"-SW-... 2600920..."
    // O assunto (Nº do contrato, 0000-00-0000) serve de âncora: o que vem antes dele é "cliente + plataforma".
    const capa = texto.match(/Prepared\s+for:\s*Location:\s*Subject:\s*Component\s+ID:\s*TEAM\s+reference:.{0,400}?\d{1,2}\/\d{1,2}\/\d{2,4}\s+((?:(?!\d{1,2}\/\d{1,2}\/\d{2,4}).){2,40}?)\s+\d{4}-\d{2}-\d{4}\b/i);
    if (capa) r.cliente = capa[1].trim();
  }

  // sistema de reparo (fibra + resina), p.ex. "FCR-BC ST(b)": NOVO "Repair system selected FCR-BC ST(b)" / "Selected Repair System FCR-BC ST(b)"
  // | ANTIGO "Material System: FCR-BC-ST(b) (Biaxial Carbon with ST(b) resin)". Só BC/QC como fibra: "FCR-EP HT" (massa de nivelamento) não conta.
  if ((m = texto.match(/\bFCR[-\s]?(BC|QC)[-\s]+(ST\s*\(\s*b\s*\)|HT|UT)(?![\w(])/i))) {
    r.sistema = 'FCR-' + m[1].toUpperCase() + ' ' + (/^st/i.test(m[2]) ? 'ST(b)' : m[2].toUpperCase());
  } else {
    const fib = texto.match(/(?:Carbon|Glass)\s+fabric:\s*(BC|QC)\b/i), res = texto.match(/Resin\s+system:\s*(ST\s*\(\s*b\s*\)|HT|UT)/i);
    if (fib && res) r.sistema = 'FCR-' + fib[1].toUpperCase() + ' ' + (/^st/i.test(res[1]) ? 'ST(b)' : res[1].toUpperCase());
  }

  return r;
}

// ── Comparação ─────────────────────────────────────────────────────────────

const _fmtNum = n => { const v = Math.round(n * 10) / 10; return String(v).replace('.', ','); };

// Pressão digitada -> candidatos em kPa. Sem unidade é ambíguo (kPa ou bar): devolve os dois.
function _pressaoDigitadaKpa(txt) {
  const m = String(txt || '').trim().toLowerCase().match(/^(\d+(?:[.,]\d+)?)\s*([a-z/²0-9.]*)/);
  if (!m) return null;
  const n = _n(m[1]), u = m[2].replace(/[.\s]/g, '');
  const f = { '': null, kpa: 1, mpa: 1000, bar: 100, barg: 100, bara: 100, 'n/mm2': 1000, 'n/mm²': 1000, nmm2: 1000, 'kgf/cm2': 98.0665, 'kgf/cm²': 98.0665, psi: 6.89476 }[u];
  if (u === '') return [n, n * 100];
  return f ? [n * f] : null;
}

// Campos do certificado que são lidos/comparados com o memorial
const MEM_CAMPOS = [
  { id: 'cgCliente',  tipo: 'cliente', get: d => d.cliente,  nome: 'cliente / plataforma' },
  { id: 'cgPProj',    tipo: 'pressao', get: d => d.pProjKpa, nome: 'pressão de projeto' },
  { id: 'cgPOper',    tipo: 'pressao', get: d => d.pOperKpa, nome: 'pressão de operação' },
  { id: 'cgTProj',    tipo: 'temp',    get: d => d.tProj,    nome: 'temperatura de projeto' },
  { id: 'cgTOper',    tipo: 'temp',    get: d => d.tOper,    nome: 'temperatura de operação' },
  { id: 'cgVida',     tipo: 'anos',    get: d => d.vida,     nome: 'vida útil' },
  { id: 'cgGarantia', tipo: 'anos',    get: d => d.garantia, nome: 'garantia' },
  { id: 'cgTag',      tipo: 'tag',     nome: 'TAG' },
  { id: 'cgSerial',   tipo: 'lot',     nome: 'Lot No.' },
  { id: 'furoBloco',  tipo: 'furo',    nome: 'furo na linha' },   // só aviso embaixo da seção, sem campo
];

const _normTexto = s => String(s || '').toUpperCase().replace(/[″”“’'`´]/g, '"').replace(/\s+/g, '');

// valor do cálculo no formato em que vai para o campo do certificado
function _valorParaCampo(c, d) {
  const v = c.get && c.get(d);
  if (v == null) return null;
  return c.tipo === 'pressao' ? _fmtNum(v) + ' KPA' : c.tipo === 'temp' ? _fmtNum(v) : String(v);
}

function _preencherCampo(id, valor) {
  const el = document.getElementById(id);
  if (!el) return;
  el.value = valor;
  el.classList.add('campo-sincronizado'); // borda verde = preenchido automaticamente; some quando o usuário edita
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function _hintDoCampo(id) {
  const el = document.getElementById(id);
  const campo = el && (el.closest('.field') || el);
  if (!campo) return null;
  let h = campo.querySelector('.calc-hint');
  if (!h) { h = document.createElement('small'); h.className = 'calc-hint'; campo.appendChild(h); }
  return h;
}

// "101 kPa", "70 °C", "20 anos", "1 ano (corrosão interna)" — para a nota embaixo dos campos
function _valorLegivel(c, d) {
  const v = c.get(d);
  if (c.tipo === 'cliente') return v;
  if (c.tipo === 'pressao') return _fmtNum(v) + ' kPa';
  if (c.tipo === 'temp') return _fmtNum(v) + ' °C';
  return anosTxt(v) + (c.id === 'cgGarantia' ? ' (corrosão ' + (d.local === 'internal' ? 'interna' : 'externa') + ')' : '');
}

// Furo na linha (defeito passante): só um AVISO (não há campo no certificado). Perforation/leak no memorial = há furo
function _avisoFuro(h, d) {
  if (!d.furo) { h.style.display = 'none'; return; }
  if (d.furo === 'SIM') { h.classList.add('diverge'); h.textContent = '⚠ há furo no cálculo (' + d.tipoDefeito + ')'; }
  else { h.classList.add('neutro'); h.textContent = 'cálculo: sem furo (' + d.tipoDefeito + ')'; }
}

// Sistema de reparo lido do cálculo -> folha de dados técnicos (TDS) correspondente na etapa 8
const FICHA_DO_SISTEMA = {
  'FCR-BC ST(b)': 'FCR-BC-ST-TDS', 'FCR-BC HT': 'FCR-BC-HT-TDS',
  'FCR-QC ST(b)': 'FCR-QC-ST-TDS', 'FCR-QC HT': 'FCR-QC-HT-TDS', 'FCR-QC UT': 'FCR-QC-UT-TDS',
};

// Marca a TDS do sistema lido. Troca a que o próprio sistema marcou antes (data-auto); o que o usuário marcou à mão fica.
function selecionarFichaDoSistema(sistema) {
  const valor = FICHA_DO_SISTEMA[sistema];
  const marcar = (el, on) => { if (el.checked !== on) { el.checked = on; el.dispatchEvent(new Event('change', { bubbles: true })); } };
  document.querySelectorAll('input[name="ficha"][data-auto="1"]').forEach(el => { if (el.value !== valor) { marcar(el, false); delete el.dataset.auto; } });
  const alvo = valor && document.querySelector('input[name="ficha"][value="' + valor + '"]');
  if (alvo && !alvo.checked) { alvo.dataset.auto = '1'; marcar(alvo, true); }
}

// Reescreve o texto de comparação embaixo de cada campo, de acordo com o memorial atual e o que está digitado
function atualizarComparacaoMemorial() {
  const d = STATE.memorial;
  // Fichas técnicas (etapa 8): só um aviso com o sistema de reparo lido do cálculo (fibra + resina)
  const fa = document.getElementById('fichaAviso');
  if (fa) {
    fa.style.display = d && d.sistema ? 'block' : 'none';
    fa.textContent = d && d.sistema ? 'ℹ no cálculo: ' + d.sistema + (FICHA_DO_SISTEMA[d.sistema] ? ' — TDS ' + d.sistema + ' marcada automaticamente; confira as demais fichas' : ' — não há TDS deste sistema na lista; confira as fichas técnicas marcadas') : '';
  }
  for (const c of MEM_CAMPOS) {
    const h = _hintDoCampo(c.id);
    if (!h) continue;
    const el = document.getElementById(c.id);
    const digitado = (el.value || '').trim();
    h.className = 'calc-hint';
    h.textContent = '';
    if (!d || d.semTexto) { h.style.display = 'none'; continue; }
    h.style.display = 'block';
    if (c.tipo === 'furo') { _avisoFuro(h, d); continue; }

    let texto = '', status = null, usar = null;
    if (c.tipo === 'tag' || c.tipo === 'lot') {
      if (!digitado) { h.style.display = 'none'; continue; }
      const alvo = c.tipo === 'tag' ? _normTexto(digitado) : digitado.replace(/\s+/g, '');
      const achou = _normTexto(d.texto).includes(alvo);
      status = achou ? 'ok' : 'diverge';
      texto = achou ? (c.nome + ' confere com o memorial') : (c.nome + ' não aparece no memorial');
    } else {
      const v = c.get(d);
      if (v == null) { h.classList.add('neutro'); h.textContent = 'cálculo: não encontrado no memorial'; continue; }
      if (c.tipo === 'pressao') {
        texto = 'cálculo: ' + _fmtNum(v) + ' kPa (' + String(Math.round(v) / 100).replace('.', ',') + ' bar)';
        const cand = _pressaoDigitadaKpa(digitado);
        if (cand) status = cand.some(k => Math.abs(k - v) <= Math.max(2, v * 0.05)) ? 'ok' : 'diverge';
      } else if (c.tipo === 'temp') {
        texto = 'cálculo: ' + _fmtNum(v) + ' °C';
        const t = parseFloat(digitado.replace(',', '.'));
        if (!isNaN(t)) status = Math.abs(t - v) <= 0.5 ? 'ok' : 'diverge';
      } else if (c.tipo === 'cliente') {
        texto = 'cálculo: ' + v + ' (Operator / Location)';
        if (digitado) status = _normTexto(digitado).replace(/-/g, '') === _normTexto(v).replace(/-/g, '') ? 'ok' : 'diverge';
      } else { // anos
        texto = 'cálculo: ' + anosTxt(v) + (c.id === 'cgGarantia' ? ' (corrosão ' + (d.local === 'internal' ? 'interna' : 'externa') + ')' : ' (Design Lifetime)');
        const t = parseFloat(digitado.replace(',', '.'));
        if (!isNaN(t)) status = Math.abs(t - _n(v)) < 0.001 ? 'ok' : 'diverge';
      }
      if (status !== 'ok') usar = _valorParaCampo(c, d);
    }
    h.classList.add(status || 'neutro');
    h.appendChild(document.createTextNode((status === 'ok' ? '✓ ' : status === 'diverge' ? '⚠ ' : '') + texto + (status === 'diverge' && c.tipo !== 'tag' && c.tipo !== 'lot' ? ' — diferente do campo' : '')));
    if (usar) {
      const a = document.createElement('a');
      a.href = '#'; a.className = 'calc-usar'; a.textContent = 'usar';
      a.onclick = e => { e.preventDefault(); _preencherCampo(c.id, usar); };
      h.append(' · ', a);
    }
  }
}

// ── Fluxo: anexar o memorial ───────────────────────────────────────────────

// fonte: File ou ArrayBuffer. preencher=false: só lê e compara (usado ao restaurar rascunho)
async function lerMemorialParaCertificado(fonte, { preencher = true } = {}) {
  const nota = document.getElementById('memorialNota');
  const mostrar = (txt, erro) => { if (!nota) return; nota.textContent = txt; nota.style.display = txt ? 'block' : 'none'; nota.style.color = erro ? '#d32f2f' : ''; };
  try {
    const d = await extrairDadosMemorial(fonte instanceof ArrayBuffer ? fonte : await fonte.arrayBuffer());
    if (!d) return;
    STATE.memorial = d;
    if (d.semTexto) {
      mostrar('Memorial sem texto legível (imagem): preencha os dados do certificado manualmente.', true);
      atualizarComparacaoMemorial();
      return;
    }
    const lidos = [], faltou = [];
    for (const c of MEM_CAMPOS) {
      if (c.tipo === 'tag' || c.tipo === 'lot' || c.tipo === 'furo') continue;
      const valor = _valorParaCampo(c, d);
      if (valor == null) { faltou.push(c.nome); continue; }
      lidos.push(c.nome + ' ' + _valorLegivel(c, d));
      if (!preencher) continue;
      const el = document.getElementById(c.id);
      const sempre = c.tipo === 'anos'; // vida útil e garantia vêm com valor padrão: o memorial prevalece ao anexar
      if (sempre || !el.value.trim() || el.classList.contains('campo-sincronizado')) _preencherCampo(c.id, valor);
    }
    if (d.sistema) lidos.push('sistema de reparo ' + d.sistema);
    if (preencher) selecionarFichaDoSistema(d.sistema);
    if (d.furo) lidos.push(d.furo === 'SIM' ? 'HÁ FURO no cálculo (' + d.tipoDefeito + ')' : 'sem furo (' + d.tipoDefeito + ')');
    if (!lidos.length) mostrar('Não encontrei os dados do cálculo no memorial (modelo não reconhecido): preencha manualmente.', true);
    else mostrar((preencher ? 'Lido do memorial' : 'Memorial') + (d.modelo ? ' (modelo ' + d.modelo + ')' : '') + ': ' + lidos.join(' · ') + '. Os campos continuam editáveis; embaixo de cada um aparece o valor do cálculo.'
      + (faltou.length ? ' Não encontrei: ' + faltou.join(', ') + '.' : ''));
    atualizarComparacaoMemorial();
  } catch (e) {
    console.warn('lerMemorialParaCertificado:', e);
    mostrar('Não consegui ler o memorial: preencha os dados do certificado manualmente.', true);
  }
}

// Ao restaurar rascunho: o memorial vem junto nos uploads; só refaz a comparação (não mexe nos campos)
function reanalisarMemorial() {
  if (STATE.uploads.mem) lerMemorialParaCertificado(STATE.uploads.mem, { preencher: false });
}

// ── Ligações ───────────────────────────────────────────────────────────────
(function () {
  const memFile = document.getElementById('memFile');
  if (memFile) memFile.addEventListener('change', () => { const f = memFile.files[0]; if (f) lerMemorialParaCertificado(f); });
  // TDS do sistema (fibra + resina) marca junto a ficha técnica da resina (mesma resina: ST(b) -> FCR-ST(b), HT -> FCR-HT, UT -> FCR-UT).
  // Vale para clique manual e para a seleção automática (que dispara 'change'); ao desmarcar, a resina só sai se nenhuma outra TDS dela sobrar marcada.
  const resinaDaTds = v => ({ ST: 'FCR-ST(b)', HT: 'FCR-HT', UT: 'FCR-UT-TDS' })[(/^FCR-(?:BC|QC)-(ST|HT|UT)-TDS$/.exec(v) || [])[1]];
  document.querySelectorAll('input[name="ficha"]').forEach(el => {
    const resina = resinaDaTds(el.value);
    if (!resina) return;
    el.addEventListener('change', () => {
      const alvo = document.querySelector('input[name="ficha"][value="' + resina + '"]');
      if (!alvo) return;
      const outras = [...document.querySelectorAll('input[name="ficha"]:checked')].filter(o => o !== el && resinaDaTds(o.value) === resina);
      const marcar = el.checked || outras.length > 0;
      if (alvo.checked !== marcar) { alvo.checked = marcar; alvo.dispatchEvent(new Event('change', { bubbles: true })); }
    });
  });
  // marcou/desmarcou uma ficha à mão: deixa de ser "automática" (um novo memorial não a troca mais)
  document.querySelectorAll('input[name="ficha"]').forEach(el => el.addEventListener('change', e => { if (e.isTrusted) delete el.dataset.auto; }));
  // recompara enquanto o usuário edita os campos (TAG do certificado é espelhada da contracapa: espera a sincronização)
  const atualizar = () => setTimeout(atualizarComparacaoMemorial, 0);
  [...MEM_CAMPOS.map(c => c.id), 'tagEquip'].forEach(id => {
    const el = document.getElementById(id);
    if (el) ['input', 'change'].forEach(ev => el.addEventListener(ev, atualizar));
  });
})();
