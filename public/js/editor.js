import { escapeHtml } from './dom.js';
import { countWords, estimateLines } from './lint.js';

const SEVERITY_RANK = { error: 0, warning: 1, info: 2 };

function rank(severity) {
  return SEVERITY_RANK[severity] ?? 9;
}

export class EssayEditor {
  constructor({ textarea, backdrop, minimap, onChange, onCursor }) {
    this.textarea = textarea;
    this.backdrop = backdrop;
    this.minimap = minimap;
    this.onChange = onChange;
    this.onCursor = onCursor;
    this.value = '';
    this.problems = [];
    this.lineEls = [];
    this.activeLine = 1;
    this.minimapEnabled = true;
    this.bind();
    this.observe();
    this.render();
  }

  bind() {
    this.textarea.addEventListener('input', () => {
      this.value = this.textarea.value;
      this.render();
      this.onChange?.(this.value);
    });

    this.textarea.addEventListener('scroll', () => this.syncScroll());

    const cursorEvent = () => this.updateCursor();
    this.textarea.addEventListener('click', cursorEvent);
    this.textarea.addEventListener('keyup', (event) => {
      if (
        event.key.startsWith('Arrow') ||
        ['Home', 'End', 'PageUp', 'PageDown', 'Enter', 'Tab'].includes(event.key)
      ) {
        cursorEvent();
      }
    });
    this.textarea.addEventListener('select', cursorEvent);
    this.textarea.addEventListener('focus', cursorEvent);
    document.addEventListener('selectionchange', () => {
      if (document.activeElement === this.textarea) cursorEvent();
    });

    if (this.minimap) {
      this.minimap.addEventListener('pointerdown', (event) => this.handleMinimapPointer(event));
    }
  }

  observe() {
    if (typeof ResizeObserver === 'undefined') return;
    this.resizeObserver = new ResizeObserver(() => {
      this.syncDimensions();
      this.drawMinimap();
    });
    this.resizeObserver.observe(this.textarea);
    if (this.minimap) this.resizeObserver.observe(this.minimap);
  }

  setValue(text, { focus = false, cursorAtEnd = false } = {}) {
    this.value = String(text ?? '');
    this.textarea.value = this.value;
    if (cursorAtEnd) {
      const end = this.value.length;
      this.textarea.setSelectionRange(end, end);
    } else {
      this.textarea.setSelectionRange(0, 0);
    }
    this.render();
    if (focus) this.textarea.focus();
  }

  getValue() {
    return this.textarea.value;
  }

  setProblems(problems) {
    this.problems = Array.isArray(problems) ? problems : [];
    this.render();
  }

  setFontSize(px) {
    const value = `${px}px`;
    this.textarea.style.fontSize = value;
    this.backdrop.style.fontSize = value;
    this.syncDimensions();
    this.drawMinimap();
  }

  setMinimapEnabled(enabled) {
    this.minimapEnabled = Boolean(enabled);
    if (this.minimap) {
      this.minimap.classList.toggle('hidden', !this.minimapEnabled);
    }
    if (this.minimapEnabled) this.drawMinimap();
  }

  focusLine(line) {
    const total = this.value.split('\n').length;
    const target = Math.min(Math.max(1, Number(line) || 1), total);
    const lines = this.value.split('\n');
    let offset = 0;
    for (let i = 0; i < target - 1; i += 1) offset += lines[i].length + 1;
    this.textarea.focus();
    this.textarea.setSelectionRange(offset, offset + (lines[target - 1]?.length || 0));

    const el = this.lineEls[target - 1];
    if (el) {
      const top = el.offsetTop;
      const bottom = top + el.offsetHeight;
      const viewTop = this.textarea.scrollTop;
      const viewBottom = viewTop + this.textarea.clientHeight;
      if (top < viewTop + 24) {
        this.textarea.scrollTop = Math.max(0, top - 24);
      } else if (bottom > viewBottom - 24) {
        this.textarea.scrollTop = Math.max(0, bottom - this.textarea.clientHeight + 24);
      }
      this.syncScroll();
    }
    this.updateCursor();
  }

  render() {
    const lines = this.value.split('\n');
    const highest = new Map();
    const marksByLine = new Map();

    for (const problem of this.problems) {
      const lineNumber = Number(problem.line);
      if (!Number.isFinite(lineNumber) || lineNumber < 1) continue;
      const current = highest.get(lineNumber);
      if (!current || rank(problem.severity) < rank(current)) {
        highest.set(lineNumber, problem.severity);
      }
      if (problem.trecho) {
        const lineText = lines[lineNumber - 1] || '';
        const found = this.locateTrecho(lineText, problem.trecho);
        if (found) {
          const list = marksByLine.get(lineNumber) || [];
          list.push({ ...found, severity: problem.severity });
          marksByLine.set(lineNumber, list);
        }
      }
    }

    const cursor = this.computeCursor();
    this.activeLine = cursor.line;

    let html = '';
    for (let i = 0; i < lines.length; i += 1) {
      const lineNumber = i + 1;
      const severity = highest.get(lineNumber);
      const classes = ['code-line'];
      if (lineNumber === this.activeLine) classes.push('active');
      if (severity) classes.push(`problem-${severity}`);
      html += `<div class="${classes.join(' ')}" data-line="${lineNumber}">${this.renderLine(
        lines[i],
        marksByLine.get(lineNumber) || []
      )}</div>`;
    }

    this.backdrop.innerHTML = html;
    this.lineEls = Array.from(this.backdrop.querySelectorAll('.code-line'));
    this.syncDimensions();
    this.syncScroll();
    this.drawMinimap();
  }

  locateTrecho(lineText, trecho) {
    if (!lineText || !trecho) return null;
    const clean = String(trecho).trim();
    if (!clean) return null;
    const exact = lineText.indexOf(clean);
    if (exact >= 0) return { start: exact, end: exact + clean.length };
    const lower = lineText.toLowerCase();
    const found = lower.indexOf(clean.toLowerCase());
    if (found >= 0) return { start: found, end: found + clean.length };
    return null;
  }

  renderLine(lineText, marks) {
    if (!marks || marks.length === 0) return escapeHtml(lineText);

    const ranges = marks
      .map((mark) => ({ ...mark }))
      .filter((mark) => mark.start >= 0 && mark.end > mark.start)
      .sort((a, b) => a.start - b.start);

    let html = '';
    let cursor = 0;
    for (const range of ranges) {
      if (range.start < cursor) continue;
      html += escapeHtml(lineText.slice(cursor, range.start));
      html += `<mark class="inline-${range.severity}">${escapeHtml(
        lineText.slice(range.start, range.end)
      )}</mark>`;
      cursor = range.end;
    }
    html += escapeHtml(lineText.slice(cursor));
    return html;
  }

  computeCursor() {
    const pos = this.textarea.selectionStart ?? 0;
    const before = this.value.slice(0, pos);
    const line = before.split('\n').length;
    const lastBreak = before.lastIndexOf('\n');
    const col = pos - lastBreak;
    return { line, col, pos };
  }

  updateCursor() {
    const { line, col } = this.computeCursor();
    this.activeLine = line;
    for (const el of this.lineEls) {
      el.classList.toggle('active', Number(el.dataset.line) === line);
    }
    this.onCursor?.({
      line,
      col,
      words: countWords(this.value),
      lines: estimateLines(this.value)
    });
  }

  syncDimensions() {
    if (!this.textarea) return;
    const width = this.textarea.clientWidth;
    const height = this.textarea.clientHeight;
    if (width > 0) this.backdrop.style.width = `${width}px`;
    if (height > 0) this.backdrop.style.height = `${height}px`;
  }

  syncScroll() {
    this.backdrop.scrollTop = this.textarea.scrollTop;
    this.backdrop.scrollLeft = this.textarea.scrollLeft;
    this.drawMinimap();
  }

  handleMinimapPointer(event) {
    if (!this.minimapEnabled) return;
    const rect = this.minimap.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    const maxScroll = this.textarea.scrollHeight - this.textarea.clientHeight;
    this.textarea.scrollTop = fraction * Math.max(0, maxScroll);
    this.syncScroll();
  }

  drawMinimap() {
    if (!this.minimap || !this.minimapEnabled) return;
    const rect = this.minimap.getBoundingClientRect();
    const width = Math.floor(rect.width);
    const height = Math.floor(rect.height);
    if (width <= 2 || height <= 2) return;

    const dpr = window.devicePixelRatio || 1;
    if (this.minimap.width !== Math.floor(width * dpr) || this.minimap.height !== Math.floor(height * dpr)) {
      this.minimap.width = Math.floor(width * dpr);
      this.minimap.height = Math.floor(height * dpr);
    }
    const ctx = this.minimap.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const lines = this.value.split('\n');
    const total = Math.max(1, lines.length);
    const problemLines = new Map();
    for (const problem of this.problems) {
      if (problem.line) problemLines.set(Number(problem.line), problem.severity);
    }

    const rowHeight = height / total;
    const barMax = Math.max(6, width - 14);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line.trim()) continue;
      const y = i * rowHeight;
      if (y > height) break;
      const severity = problemLines.get(i + 1);
      if (severity === 'error') ctx.fillStyle = 'rgba(241, 76, 76, 0.75)';
      else if (severity === 'warning') ctx.fillStyle = 'rgba(220, 220, 170, 0.6)';
      else if (severity === 'info') ctx.fillStyle = 'rgba(86, 156, 214, 0.55)';
      else ctx.fillStyle = 'rgba(204, 204, 204, 0.28)';
      const barWidth = Math.max(2, Math.min(barMax, (line.length / 80) * barMax));
      ctx.fillRect(6, y, barWidth, Math.max(1, rowHeight * 0.55));
    }

    const scrollable = Math.max(1, this.textarea.scrollHeight - this.textarea.clientHeight);
    const viewHeight = Math.max(8, (this.textarea.clientHeight / Math.max(this.textarea.scrollHeight, 1)) * height);
    const viewTop = (this.textarea.scrollTop / scrollable) * Math.max(0, height - viewHeight);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(0, viewTop, width, viewHeight);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.strokeRect(0.5, viewTop + 0.5, width - 1, Math.max(1, viewHeight - 1));
  }
}
