/**
 * Substituto 100% GRATUITO do Make (Integromat) usando Google Apps Script.
 * Como usar:
 * 1. Crie uma planilha no Google Sheets.
 * 2. Vá em Extensões > Apps Script.
 * 3. Cole este código, defina o mesmo WEBHOOK_SECRET do seu .env e salve.
 * 4. Clique em "Implantar" > "Nova implantação" > Tipo: "App da Web".
 *    - Executar como: "Eu"
 *    - Quem tem acesso: "Qualquer pessoa"
 * 5. Copie a URL gerada e coloque em SHEETS_WEBHOOK_URL no .env / Render.
 */

var WEBHOOK_SECRET = 'troque-por-um-segredo-forte';

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: 'Tutor ENEM IC Sheets Webhook' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var data = JSON.parse(raw);

    if (WEBHOOK_SECRET && data.secret !== WEBHOOK_SECRET) {
      return jsonResponse({ ok: false, error: 'Unauthorized webhook secret' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheetAval = getOrCreateSheet(ss, 'Avaliacoes', [
      'Data/Hora', 'Session ID', 'Aluno', 'Tema', 'Etapa',
      'Provedor IA', 'Modelo', 'C1', 'C2', 'C3', 'C4', 'C5',
      'Total', 'Risco Zero', 'Operadores Interparagrafos', 'Latencia (ms)'
    ]);

    var m = data.metricas || {};
    sheetAval.appendRow([
      data.timestamp || new Date().toISOString(),
      data.sessionId || '',
      data.studentName || 'Estudante',
      data.tema || 'Tema livre',
      data.etapa || 'completa',
      data.provider || '',
      data.model || '',
      Number(m.nota_c1 || 0),
      Number(m.nota_c2 || 0),
      Number(m.nota_c3 || 0),
      Number(m.nota_c4 || 0),
      Number(m.nota_c5 || 0),
      Number(m.nota_total || 0),
      m.risco_nota_zero ? 'SIM' : 'NAO',
      Number(m.operadores_interparagrafos || 0),
      Number(data.latencyMs || 0)
    ]);

    var erros = m.erros_categorizados || [];
    if (erros.length > 0) {
      var sheetErros = getOrCreateSheet(ss, 'Erros_Detalhados', [
        'Data/Hora', 'Session ID', 'Aluno', 'Tema', 'Competencia',
        'Codigo Erro', 'Gravidade', 'Descricao'
      ]);

      for (var i = 0; i < erros.length; i++) {
        var err = erros[i];
        sheetErros.appendRow([
          data.timestamp || new Date().toISOString(),
          data.sessionId || '',
          data.studentName || 'Estudante',
          data.tema || 'Tema livre',
          err.competencia || 'GERAL',
          err.codigo_erro || 'NAO_CLASSIFICADO',
          err.gravidade || 'media',
          err.descricao || ''
        ]);
      }
    }

    return jsonResponse({ ok: true, recorded: true });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}

function getOrCreateSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
