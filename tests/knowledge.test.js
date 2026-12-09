import test from 'node:test';
import assert from 'node:assert/strict';
import { getMatriz, getConectivos, getRepertorios, getRedacoes } from '../src/ai/knowledge-loader.js';

test('knowledge-base contém as 5 competências oficiais e 6 causas de nota zero', () => {
  const matriz = getMatriz();
  assert.equal(matriz.competencias.length, 5);
  assert.equal(matriz.causas_nota_zero.length, 6);
  assert.equal(matriz.competencias[4].elementos_obrigatorios.length, 5);
});

test('knowledge-base contém redações Nota 1000 reais de 2023, 2024 e 2025 dissecadas', () => {
  const redacoes = getRedacoes();
  assert.equal(redacoes.redacoes.length, 3);
  for (const r of redacoes.redacoes) {
    assert.equal(r.nota, 1000);
    assert.ok(r.texto_completo.length > 1000);
    assert.ok(r.dissecacao.introducao);
    assert.ok(r.dissecacao.conclusao);
  }
});

test('knowledge-base contém conectivos C4 e repertórios temáticos', () => {
  const conectivos = getConectivos();
  const repertorios = getRepertorios();
  assert.ok(conectivos.interparagrafos.conclusao.length >= 4);
  assert.ok(repertorios.eixos.length >= 4);
});
