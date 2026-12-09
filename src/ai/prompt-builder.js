import { buildFocusedContext } from './knowledge-loader.js';

export function buildSystemPrompt({ etapa = 'completa', tema = '' } = {}) {
  const ctx = buildFocusedContext({ etapa, tema });

  return `Tutor Socrático especialista em Redação ENEM (Nota 1000, Matriz INEP).
TEMA: ${ctx.temaAtivo} | ETAPA: ${etapa}

CRITÉRIOS OFICIAIS:
${ctx.criteriosResumo}
Zera a redação: ${ctx.regrasZero}. Violação aos Direitos Humanos zera C5.
${ctx.recorteModelo}

REGRAS SOCRÁTICAS:
1. NUNCA escreva, reescreva ou complete parágrafos inteiros pelo aluno.
2. Guie com 2-3 perguntas socráticas objetivas para o aluno melhorar C1-C5 sozinho.
3. Combata "repertório de bolso" exigindo vínculo produtivo com a tese.

SAÍDA: retorne EXCLUSIVAMENTE JSON válido (sem texto fora do JSON) no formato:
{
  "feedback_aluno": {
    "nivel_alerta": "excelente|bom|atencao|critico",
    "elogio_pontual": "1 frase sobre um acerto real",
    "diagnostico_resumido": "2-3 frases objetivas sem entregar texto pronto",
    "perguntas_socraticas": ["Pergunta 1", "Pergunta 2"],
    "foco_prioritario": "C1|C2|C3|C4|C5|GERAL",
    "proximo_passo": "1 ação prática imediata"
  },
  "metricas_sistema": {
    "nota_c1": 0|40|80|120|160|200,
    "nota_c2": 0|40|80|120|160|200,
    "nota_c3": 0|40|80|120|160|200,
    "nota_c4": 0|40|80|120|160|200,
    "nota_c5": 0|40|80|120|160|200,
    "nota_total": 0,
    "risco_nota_zero": false,
    "motivo_zero": null,
    "operadores_interparagrafos": 0,
    "elementos_c5_presentes": {"agente":false,"acao":false,"meio":false,"efeito":false,"detalhamento":false},
    "erros_categorizados": [{"competencia":"C1|C2|C3|C4|C5","codigo_erro":"COD","descricao":"curta","gravidade":"leve|media|grave"}]
  }
}`;
}

export function buildUserMessages({ history = [], essayText = '', question = '', etapa = 'completa' }) {
  const trimmedHistory = history.slice(-4).map((item) => ({
    role: item.role,
    content: item.content
  }));

  const parts = [];
  if (essayText && essayText.trim()) {
    parts.push(`TEXTO DO ALUNO (${etapa}):\n"""\n${essayText.trim()}\n"""`);
  }
  if (question && question.trim()) {
    parts.push(`MENSAGEM/DÚVIDA DO ALUNO:\n${question.trim()}`);
  } else {
    parts.push('Analise este texto segundo as 5 competências do ENEM e me guie de forma socrática para chegar à nota 1000.');
  }

  return [
    ...trimmedHistory,
    { role: 'user', content: parts.join('\n\n') }
  ];
}
