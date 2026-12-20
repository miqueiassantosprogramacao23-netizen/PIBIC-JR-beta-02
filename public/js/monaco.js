/**
 * Integração com o Monaco Editor (o motor real do VS Code).
 *
 * Carregado sob demanda via CDN com fallback automático para o editor leve
 * (editor.js) quando o dispositivo é móvel, a tela é pequena ou a CDN falha.
 * A linguagem "redacao" tem destaque para conectivos, repertórios, citações e
 * números, além de diagnósticos (squiggles), hover, code actions (lâmpada),
 * dobramento por parágrafo, outline (símbolos) e autocomplete de conectivos e
 * repertórios.
 */

import { analyzeStructure } from './structure.js';
import { countWords, estimateLines } from './lint.js';

const MONACO_VERSION = '0.52.2';
const CDN = `https://cdn.jsdelivr.net/npm/monaco-editor@${MONACO_VERSION}/min/vs`;
const LOAD_TIMEOUT_MS = 12000;

const FALLBACK_INTER = [
  'Em primeira análise',
  'Sob essa ótica',
  'Em primeiro plano',
  'A princípio',
  'Nesse sentido',
  'Ademais',
  'Outrossim',
  'Além disso',
  'Soma-se a isso o fato de que',
  'Em segunda análise',
  'Em contrapartida',
  'Entretanto',
  'Todavia',
  'Por outro lado',
  'Portanto',
  'Depreende-se, portanto, que',
  'Diante do exposto',
  'Infere-se, portanto, que',
  'Logo'
];

const FALLBACK_INTRA = [
  'uma vez que',
  'haja vista que',
  'visto que',
  'em razão de',
  'consequentemente',
  'em decorrência disso',
  'desse modo',
  'dessa forma',
  'por conseguinte',
  'contudo',
  'no entanto',
  'embora',
  'apesar de',
  'tal problemática',
  'essa perspectiva',
  'esse cenário',
  'tal premissa'
];

const FALLBACK_CLICHES = [
  'desde os tempos remotos',
  'nos dias de hoje',
  'hoje em dia',
  'é sabido que',
  'todos sabemos que',
  'com o avanço da tecnologia',
  'vivemos em uma sociedade',
  'de suma importância',
  'faz-se necessário'
];

const fallbackConnectives = {
  interparagrafos: {
    desenvolvimento_1: FALLBACK_INTER.slice(0, 5),
    desenvolvimento_2_adicao: FALLBACK_INTER.slice(5, 10),
    desenvolvimento_2_oposicao: FALLBACK_INTER.slice(10, 14),
    conclusao: FALLBACK_INTER.slice(14)
  },
  intraparagrafos: {
    explicacao_causa: FALLBACK_INTRA.slice(0, 5),
    consequencia: FALLBACK_INTRA.slice(5, 10),
    ressalva_contraste: FALLBACK_INTRA.slice(10, 14),
    retomada_referencial: FALLBACK_INTRA.slice(14)
  }
};

let monacoPromise = null;
let monacoLoaded = null;
let languageConfigured = false;
let providersRegistered = false;
let tutorHandler = null;
let knowledge = {
  connectives: fallbackConnectives,
  repertorios: null,
  installedPacks: []
};

function escapeRegExp(text) {
  return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function listInterparagrafos() {
  const groups = knowledge.connectives?.interparagrafos || fallbackConnectives.interparagrafos;
  return [...new Set(Object.values(groups).flat().filter(Boolean))];
}

function listIntraparagrafos() {
  const groups = knowledge.connectives?.intraparagrafos || fallbackConnectives.intraparagrafos;
  return [...new Set(Object.values(groups).flat().filter(Boolean))];
}

export function setMonacoKnowledge({ connectives, repertorios, installedPacks } = {}) {
  if (connectives) knowledge.connectives = connectives;
  if (repertorios) knowledge.repertorios = repertorios;
  if (Array.isArray(installedPacks)) knowledge.installedPacks = installedPacks;
}

export function setMonacoTutorHandler(handler) {
  tutorHandler = handler;
}

export function monacoEligible() {
  if (typeof window === 'undefined') return false;
  if (window.__forceLightEditor) return false;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
  const small = window.innerWidth < 900;
  return !coarse && !small;
}

function injectScript(src, timeoutMs) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-monaco-loader="1"]`);
    if (existing) {
      if (window.require?.config) return resolve();
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Falha ao carregar o Monaco.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.monacoLoader = '1';
    const timer = window.setTimeout(() => {
      script.remove();
      reject(new Error('Tempo esgotado ao carregar o Monaco.'));
    }, timeoutMs);
    script.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      script.remove();
      reject(new Error('Falha ao baixar o motor do editor (CDN indisponível).'));
    };
    document.head.appendChild(script);
  });
}

function configureEnvironment() {
  const workerBase = `${CDN}/`;
  window.MonacoEnvironment = {
    getWorkerUrl(_moduleId, _label) {
      const code = `self.MonacoEnvironment = { baseUrl: ${JSON.stringify(workerBase)} }; importScripts(${JSON.stringify(
        `${CDN}/base/worker/workerMain.js`
      )});`;
      return `data:text/javascript;charset=utf-8,${encodeURIComponent(code)}`;
    }
  };
}

export async function loadMonaco() {
  if (monacoLoaded) return monacoLoaded;
  if (monacoPromise) return monacoPromise;

  monacoPromise = (async () => {
    if (window.monaco?.editor) {
      monacoLoaded = window.monaco;
      return monacoLoaded;
    }
    configureEnvironment();
    await injectScript(`${CDN}/loader.js`, LOAD_TIMEOUT_MS);
    if (!window.require?.config) throw new Error('Loader do Monaco indisponível.');
    window.require.config({ paths: { vs: CDN } });
    await new Promise((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error('Tempo esgotado ao iniciar o Monaco.')),
        LOAD_TIMEOUT_MS + 6000
      );
      window.require(
        ['vs/editor/editor.main'],
        () => {
          window.clearTimeout(timer);
          resolve();
        },
        (error) => {
          window.clearTimeout(timer);
          reject(error instanceof Error ? error : new Error('Falha ao iniciar o Monaco.'));
        }
      );
    });
    if (!window.monaco?.editor) throw new Error('Monaco carregou sem a API de editor.');
    monacoLoaded = window.monaco;
    return monacoLoaded;
  })();

  try {
    return await monacoPromise;
  } catch (error) {
    monacoPromise = null;
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Linguagem "redacao"                                                 */
/* ------------------------------------------------------------------ */

function buildRegex(words) {
  const unique = [...new Set(words.map((word) => String(word || '').trim()).filter(Boolean))].sort(
    (a, b) => b.length - a.length
  );
  if (unique.length === 0) return null;
  return new RegExp(`\\b(${unique.map(escapeRegExp).join('|')})\\b`);
}

export function configureRedacaoLanguage(monaco) {
  if (languageConfigured) return;
  languageConfigured = true;

  monaco.languages.register({ id: 'redacao', extensions: ['.enem', '.redacao'] });

  monaco.languages.setLanguageConfiguration('redacao', {
    brackets: [
      ['(', ')'],
      ['[', ']'],
      ['{', '}']
    ],
    autoClosingPairs: [
      { open: '"', close: '"' },
      { open: '“', close: '”' },
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '“', close: '”' }
    ],
    surroundingPairs: [
      { open: '"', close: '"' },
      { open: '(', close: ')' },
      { open: '[', close: ']' }
    ],
    wordPattern: /[\p{L}\p{N}]+/gu
  });

  const interRe = buildRegex(listInterparagrafos());
  const intraRe = buildRegex(listIntraparagrafos());
  const clicheRe = buildRegex(FALLBACK_CLICHES);
  const rules = [];
  if (interRe) rules.push([interRe, 'keyword']);
  if (intraRe) rules.push([intraRe, 'operator']);
  if (clicheRe) rules.push([clicheRe, 'invalid']);
  rules.push(
    [/"(?:[^"\\]|\\.)*"/, 'string'],
    [/“[^”]*”/, 'string'],
    [/\b(lei|artigo|constituição|estatuto|decreto)\b/, 'type'],
    [/\b\d{1,3}(\.\d{3})*([.,]\d+)?%?/, 'number']
  );

  monaco.languages.setMonarchTokensProvider('redacao', {
    ignoreCase: true,
    defaultToken: '',
    tokenizer: {
      root: rules
    }
  });

  monaco.editor.defineTheme('redacao-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: 'C586C0', fontStyle: 'bold' },
      { token: 'operator', foreground: '569CD6' },
      { token: 'invalid', foreground: 'CE9178', fontStyle: 'italic' },
      { token: 'string', foreground: 'CE9178' },
      { token: 'type', foreground: '4EC9B0' },
      { token: 'number', foreground: 'B5CEA8' }
    ],
    colors: {
      'editor.background': '#1e1e1e',
      'editor.foreground': '#d4d4d4',
      'editorLineNumber.foreground': '#6e7681',
      'editorLineNumber.activeForeground': '#c6c6c6',
      'editor.activeLineNumber.foreground': '#c6c6c6',
      'editor.lineHighlightBackground': '#ffffff09',
      'editor.selectionBackground': '#264f78',
      'editor.inactiveSelectionBackground': '#3a3d41',
      'editorIndentGuide.background1': '#2b2b2b',
      'editorIndentGuide.activeBackground1': '#3c3c3c',
      'editorWidget.background': '#252526',
      'editorWidget.border': '#454545',
      'editorSuggestWidget.background': '#252526',
      'editorSuggestWidget.selectedBackground': '#04395e',
      'editorHoverWidget.background': '#252526',
      'editorGutter.background': '#1e1e1e',
      'minimap.background': '#1e1e1e',
      'scrollbarSlider.background': '#79797966',
      'scrollbarSlider.hoverBackground': '#a6a6a6aa'
    }
  });

  registerProviders(monaco);
}

function registerProviders(monaco) {
  if (providersRegistered) return;
  providersRegistered = true;

  // Diagnósticos como ações de código (lâmpada do VS Code).
  monaco.editor.registerCommand('redacao.tutorHelp', (_accessor, payload) => {
    tutorHandler?.(payload || {});
  });

  monaco.languages.registerCodeActionProvider('redacao', {
    provideCodeActions(model, range) {
      const line = range.startLineNumber;
      const markers = monaco.editor
        .getModelMarkers({ resource: model.uri })
        .filter((marker) => marker.startLineNumber === line);
      const actions = markers.map((marker) => ({
        title: `Tutor: ${marker.message.split('\n')[0]}`,
        kind: 'quickfix',
        command: {
          id: 'redacao.tutorHelp',
          title: 'Pedir ajuda ao tutor',
          arguments: [{ line, code: marker.code, message: marker.message }]
        }
      }));
      actions.push({
        title: markers.length
          ? 'Pedir ajuda ao tutor sobre esta linha'
          : 'Pedir ao tutor uma pergunta socrática sobre esta linha',
        kind: 'refactor',
        command: {
          id: 'redacao.tutorHelp',
          title: 'Pedir ajuda ao tutor',
          arguments: [{ line, code: markers[0]?.code || null, message: markers[0]?.message || null }]
        }
      });
      return { actions, dispose() {} };
    }
  });

  // Hover mostra o diagnóstico completo + dica.
  monaco.languages.registerHoverProvider('redacao', {
    provideHover(model, position) {
      const markers = monaco.editor
        .getModelMarkers({ resource: model.uri })
        .filter(
          (marker) =>
            marker.startLineNumber <= position.lineNumber && marker.endLineNumber >= position.lineNumber
        );
      if (markers.length === 0) return null;
      const contents = markers.flatMap((marker) => {
        const parts = [{ value: `**${marker.message.split('\n')[0]}**` }];
        const lines = String(marker.message).split('\n').filter(Boolean);
        if (lines.length > 1) parts.push({ value: lines.slice(1).join('\n') });
        return parts;
      });
      return { contents };
    }
  });

  // Autocomplete de conectivos e repertórios (pacotes instalados).
  monaco.languages.registerCompletionItemProvider('redacao', {
    triggerCharacters: [' ', ',', '.', ';'],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn
      };
      const suggestions = [];
      const groups = knowledge.connectives?.interparagrafos || fallbackConnectives.interparagrafos;
      const labels = {
        desenvolvimento_1: 'Abrir o D1',
        desenvolvimento_2_adicao: 'Somar no D2',
        desenvolvimento_2_oposicao: 'Contrastar no D2',
        conclusao: 'Concluir'
      };
      for (const [group, values] of Object.entries(groups)) {
        for (const value of values || []) {
          suggestions.push({
            label: value,
            kind: monaco.languages.CompletionItemKind.Keyword,
            insertText: value,
            detail: labels[group] || 'Conectivo interparágrafo',
            documentation:
              'Operador interparágrafo. Use no início do parágrafo e garanta que a relação lógica (soma, oposição ou conclusão) seja verdadeira.',
            range,
            sortText: `1_${value}`
          });
        }
      }
      const intraGroups = knowledge.connectives?.intraparagrafos || fallbackConnectives.intraparagrafos;
      for (const [group, values] of Object.entries(intraGroups)) {
        for (const value of values || []) {
          suggestions.push({
            label: value,
            kind: monaco.languages.CompletionItemKind.Operator,
            insertText: value,
            detail: `Coesão interna · ${group.replace(/_/g, ' ')}`,
            documentation: 'Conectivo intraparágrafo: liga orações e explicita a relação lógica.',
            range,
            sortText: `2_${value}`
          });
        }
      }

      const installed = knowledge.installedPacks || [];
      const eixos = knowledge.repertorios?.eixos || [];
      for (const eixo of eixos) {
        if (!installed.includes(eixo.eixo)) continue;
        for (const item of eixo.repertorios || []) {
          suggestions.push({
            label: item.fonte,
            kind: monaco.languages.CompletionItemKind.Reference,
            insertText: item.fonte,
            detail: `Repertório · ${eixo.eixo}`,
            documentation: `${item.ideia_central}\n\nComo tornar produtivo: ${item.como_tornar_produtivo}`,
            range,
            sortText: `3_${item.fonte}`
          });
        }
      }

      return { suggestions };
    }
  });

  // Símbolos/outline: cada parágrafo é um símbolo com sua função.
  monaco.languages.registerDocumentSymbolProvider('redacao', {
    provideDocumentSymbols(model) {
      const structure = analyzeStructure(model.getValue(), 'completa');
      return structure.paragraphs.map((paragraph) => {
        const endLine = Math.max(paragraph.startLine, paragraph.endLine);
        const maxColumn = model.getLineMaxColumn(endLine);
        return {
          name: `${paragraph.roleLabel} · ${paragraph.words} palavras`,
          detail: paragraph.preview,
          kind:
            paragraph.role === 'introducao'
              ? monaco.languages.SymbolKind.Module
              : paragraph.role === 'conclusao'
                ? monaco.languages.SymbolKind.Event
                : monaco.languages.SymbolKind.Class,
          range: new monaco.Range(paragraph.startLine, 1, endLine, maxColumn),
          selectionRange: new monaco.Range(paragraph.startLine, 1, paragraph.startLine, 1)
        };
      });
    }
  });

  // Dobramento (fold) por parágrafo.
  monaco.languages.registerFoldingRangeProvider('redacao', {
    provideFoldingRanges(model) {
      const structure = analyzeStructure(model.getValue(), 'completa');
      return structure.paragraphs
        .filter((paragraph) => paragraph.endLine > paragraph.startLine)
        .map((paragraph) => ({
          start: paragraph.startLine,
          end: paragraph.endLine,
          kind: monaco.languages.FoldingRangeKind.Region
        }));
    }
  });
}

/* ------------------------------------------------------------------ */
/* Editor                                                              */
/* ------------------------------------------------------------------ */

function markerSeverity(monaco, severity) {
  if (severity === 'error') return monaco.MarkerSeverity.Error;
  if (severity === 'warning') return monaco.MarkerSeverity.Warning;
  return monaco.MarkerSeverity.Info;
}

function markerRangeFor(model, monaco, problem) {
  const lineCount = model.getLineCount();
  const line = Math.min(Math.max(1, Number(problem.line) || 1), lineCount);
  const lineText = model.getLineContent(line);
  const maxCol = Math.max(1, lineText.length + 1);

  if (problem.trecho) {
    const clean = String(problem.trecho).trim();
    const exact = lineText.indexOf(clean);
    const index = exact >= 0 ? exact : lineText.toLowerCase().indexOf(clean.toLowerCase());
    if (index >= 0) {
      return new monaco.Range(line, index + 1, line, Math.min(maxCol, index + clean.length + 1));
    }
  }
  return new monaco.Range(line, 1, line, maxCol);
}

export class MonacoEssayEditor {
  constructor({
    host,
    monaco,
    value = '',
    onChange,
    onCursor,
    fontSize = 15,
    minimap = true,
    wordWrap = true,
    readOnly = false
  }) {
    this.engine = 'monaco';
    this.host = host;
    this.monaco = monaco;
    this.onChange = onChange;
    this.onCursor = onCursor;
    this.silent = false;
    this.problems = [];
    this.minimapEnabled = Boolean(minimap);
    this.wordWrap = Boolean(wordWrap);

    configureRedacaoLanguage(monaco);

    this.model = monaco.editor.createModel(String(value ?? ''), 'redacao');
    this.editor = monaco.editor.create(host, {
      model: this.model,
      theme: 'redacao-dark',
      readOnly: Boolean(readOnly),
      automaticLayout: true,
      fontSize,
      lineHeight: Math.round(fontSize * 1.7),
      fontFamily:
        getComputedStyle(document.documentElement).getPropertyValue('--mono') ||
        'ui-monospace, Menlo, Consolas, monospace',
      lineNumbers: 'on',
      lineNumbersMinChars: 3,
      glyphMargin: true,
      folding: true,
      showFoldingControls: 'mouseover',
      minimap: { enabled: this.minimapEnabled, renderCharacters: false, maxColumn: 80, showSlider: 'mouseover' },
      wordWrap: this.wordWrap ? 'on' : 'off',
      wrappingIndent: 'same',
      renderLineHighlight: 'all',
      renderWhitespace: 'selection',
      guides: { indentation: false, bracketPairs: false },
      bracketPairColorization: { enabled: false },
      suggestOnTriggerCharacters: true,
      quickSuggestions: { other: true, comments: false, strings: false },
      wordBasedSuggestions: 'off',
      parameterHints: { enabled: false },
      lightbulb: { enabled: true },
      codeLens: false,
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      cursorBlinking: 'smooth',
      cursorSmoothCaretAnimation: 'on',
      mouseWheelZoom: true,
      multiCursorModifier: 'alt',
      padding: { top: 14, bottom: 48 },
      overviewRulerLanes: 3,
      contextmenu: true,
      fixedOverflowWidgets: false,
      placeholder: 'Escreva aqui sua redação…',
      ariaLabel: 'Editor de redação ENEM'
    });

    this.editor.onDidChangeModelContent(() => {
      if (this.silent) return;
      this.onChange?.(this.getValue());
    });
    this.editor.onDidChangeCursorPosition(() => {
      if (!this.silent) this.emitCursor();
    });

    this.setProblems([]);
  }

  getValue() {
    return this.model.getValue();
  }

  setValue(text, { focus = false, cursorAtEnd = true } = {}) {
    const value = String(text ?? '');
    if (this.model.getValue() !== value) {
      this.silent = true;
      this.model.setValue(value);
      this.silent = false;
    }
    if (cursorAtEnd) {
      this.focusEnd({ focus });
    } else if (focus) {
      this.focus();
    }
    this.emitCursor();
  }

  focusEnd({ focus = true } = {}) {
    const lineCount = this.model.getLineCount();
    const line = lineCount;
    const col = this.model.getLineMaxColumn(line);
    this.editor.setPosition({ lineNumber: line, column: col });
    if (focus) this.editor.focus();
  }

  setProblems(problems) {
    this.problems = Array.isArray(problems) ? problems : [];
    const markers = this.problems.map((problem) => ({
      severity: markerSeverity(this.monaco, problem.severity),
      startLineNumber: Math.min(Math.max(1, Number(problem.line) || 1), this.model.getLineCount()),
      startColumn: 1,
      endLineNumber: Math.min(Math.max(1, Number(problem.line) || 1), this.model.getLineCount()),
      endColumn: 2,
      message: [problem.message, problem.hint, problem.competencia ? `[${problem.competencia}]` : '']
        .filter(Boolean)
        .join('\n'),
      code: problem.code || undefined,
      source: problem.source === 'ia' ? 'Tutor IA' : problem.source === 'sistema' ? 'Regras ENEM' : 'Tutor local'
    }));
    const ranged = this.problems.map((problem, index) => ({
      ...markers[index],
      ...(() => {
        const range = markerRangeFor(this.model, this.monaco, problem);
        return {
          startLineNumber: range.startLineNumber,
          startColumn: range.startColumn,
          endLineNumber: range.endLineNumber,
          endColumn: range.endColumn
        };
      })()
    }));
    this.monaco.editor.setModelMarkers(this.model, 'redacao', ranged);
  }

  setFontSize(px) {
    this.editor.updateOptions({ fontSize: px, lineHeight: Math.round(px * 1.7) });
    this.editor.layout();
  }

  setMinimapEnabled(enabled) {
    this.minimapEnabled = Boolean(enabled);
    this.editor.updateOptions({ minimap: { enabled: this.minimapEnabled } });
  }

  setWordWrap(enabled) {
    this.wordWrap = Boolean(enabled);
    this.editor.updateOptions({ wordWrap: this.wordWrap ? 'on' : 'off' });
  }

  focusLine(line, { select = true } = {}) {
    const total = this.model.getLineCount();
    const target = Math.min(Math.max(1, Number(line) || 1), total);
    const maxColumn = this.model.getLineMaxColumn(target);
    if (select) {
      this.editor.setSelection(
        new this.monaco.Range(target, 1, target, Math.max(1, maxColumn - 1))
      );
    } else {
      this.editor.setPosition({ lineNumber: target, column: 1 });
    }
    this.editor.revealLineInCenterIfOutsideViewport(target);
    this.editor.focus();
    this.emitCursor();
  }

  revealLine(line) {
    const total = this.model.getLineCount();
    const target = Math.min(Math.max(1, Number(line) || 1), total);
    this.editor.revealLineInCenterIfOutsideViewport(target);
  }

  focus() {
    this.editor.focus();
  }

  isFocused() {
    return this.editor.hasTextFocus();
  }

  getCursor() {
    const position = this.editor.getPosition();
    const value = this.getValue();
    return {
      line: position?.lineNumber || 1,
      col: position?.column || 1,
      words: countWords(value),
      lines: estimateLines(value)
    };
  }

  emitCursor() {
    this.onCursor?.(this.getCursor());
  }

  updateCursor() {
    this.emitCursor();
  }

  getSelectionText() {
    const selection = this.editor.getSelection();
    if (!selection) return '';
    return this.model.getValueInRange(selection);
  }

  getCurrentLineText() {
    const position = this.editor.getPosition() || { lineNumber: 1 };
    return this.model.getLineContent(position.lineNumber) || '';
  }

  insertText(text) {
    const selection = this.editor.getSelection();
    if (!selection) return;
    this.editor.executeEdits('redacao-tutor', [
      { range: selection, text: String(text ?? ''), forceMoveMarkers: true }
    ]);
    this.editor.focus();
  }

  selectAll() {
    this.editor.setSelection(this.model.getFullModelRange());
    this.editor.focus();
  }

  openFind() {
    const action = this.editor.getAction('actions.find');
    if (action) action.run();
  }

  openReplace() {
    const action = this.editor.getAction('editor.action.startFindReplaceAction');
    if (action) action.run();
  }

  undo() {
    this.editor.trigger('keyboard', 'undo', null);
  }

  redo() {
    this.editor.trigger('keyboard', 'redo', null);
  }

  layout() {
    this.editor.layout();
  }

  getMonacoEditor() {
    return this.editor;
  }

  getModel() {
    return this.model;
  }

  dispose() {
    this.editor.dispose();
    this.model.dispose();
  }
}

/**
 * Diff lado a lado (usado no "split view" para comparar versões).
 */
export function createMonacoDiffEditor({ monaco, host, original, modified, fontSize = 14 }) {
  configureRedacaoLanguage(monaco);
  const originalModel = monaco.editor.createModel(String(original ?? ''), 'redacao');
  const modifiedModel = monaco.editor.createModel(String(modified ?? ''), 'redacao');
  const editor = monaco.editor.createDiffEditor(host, {
    theme: 'redacao-dark',
    automaticLayout: true,
    readOnly: true,
    renderSideBySide: true,
    fontSize,
    lineHeight: Math.round(fontSize * 1.6),
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    renderOverviewRuler: false,
    originalEditable: false,
    enableSplitViewResizing: true,
    renderIndicators: true
  });
  editor.setModel({ original: originalModel, modified: modifiedModel });
  return {
    engine: 'monaco-diff',
    update(nextOriginal, nextModified) {
      originalModel.setValue(String(nextOriginal ?? ''));
      modifiedModel.setValue(String(nextModified ?? ''));
    },
    layout() {
      editor.layout();
    },
    dispose() {
      editor.dispose();
      originalModel.dispose();
      modifiedModel.dispose();
    }
  };
}

export function getMonacoReady() {
  return Boolean(monacoLoaded);
}

export function monacoCdnBase() {
  return CDN;
}
