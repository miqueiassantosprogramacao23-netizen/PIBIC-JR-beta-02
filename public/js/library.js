export const LIBRARY_ARTICLES = [
  {
    id: 'estrutura-redacao-enem',
    title: 'Estrutura da redação ENEM em quatro parágrafos',
    category: 'Estrutura',
    minutes: 5,
    summary:
      'O esqueleto esperado pela banca: introdução com tese, dois desenvolvimentos e conclusão com proposta de intervenção.',
    blocks: [
      {
        type: 'p',
        text: 'A redação do ENEM é um texto dissertativo-argumentativo. Isso significa que você precisa defender uma tese com argumentos organizados, e não apenas comentar o tema. A estrutura de quatro parágrafos ajuda a banca a reconhecer rapidamente o seu projeto de texto.'
      },
      { type: 'h', text: '1. Introdução' },
      {
        type: 'p',
        text: 'Cumpra três movimentos: apresente um repertório sociocultural, contextualize o problema e feche com uma tese clara. A tese deve indicar sua posição e, de preferência, dois eixos que serão desenvolvidos nos parágrafos seguintes.'
      },
      {
        type: 'list',
        items: [
          'Repertório: uma referência histórica, filosófica, sociológica, literária ou de atualidades.',
          'Contextualização: relacione o repertório ao tema proposto.',
          'Tese: diga de forma direta o que será defendido.'
        ]
      },
      { type: 'h', text: '2. Desenvolvimento 1 e 2' },
      {
        type: 'p',
        text: 'Cada desenvolvimento deve ter um tópico frasal, uma explicação do argumento e uma evidência ou repertório que sustente a ideia. O segundo parágrafo não pode apenas repetir o primeiro: ele precisa acrescentar uma nova causa, consequência ou dimensão do problema.'
      },
      {
        type: 'list',
        items: [
          'Comece com um conectivo que indique a relação com o parágrafo anterior.',
          'Apresente uma ideia central antes de citar dados ou exemplos.',
          'Explique como a evidência comprova o argumento.',
          'Feche o parágrafo retomando a tese.'
        ]
      },
      { type: 'h', text: '3. Conclusão' },
      {
        type: 'p',
        text: 'A conclusão deve retomar a tese e apresentar uma proposta de intervenção articulada com o problema discutido. Evite introduzir um argumento novo ou apenas resumir o que já foi dito.'
      },
      {
        type: 'note',
        title: 'Antes de entregar',
        text: 'Verifique se cada parágrafo tem uma função clara e se a conclusão responde ao problema apresentado na introdução.'
      }
    ]
  },
  {
    id: 'competencias-enem',
    title: 'As cinco competências avaliadas na redação',
    category: 'Avaliação',
    minutes: 6,
    summary:
      'Entenda o que cada competência pede e quais decisões de escrita ajudam a evitar perda de pontos.',
    blocks: [
      {
        type: 'p',
        text: 'A nota da redação é formada por cinco competências, cada uma valendo até 200 pontos. Conhecer os critérios ajuda a revisar o próprio texto com mais objetividade.'
      },
      { type: 'h', text: 'C1 — Domínio da norma culta' },
      {
        type: 'p',
        text: 'Avalia gramática, ortografia, pontuação, concordância, regência e escolha de registro. Não é necessário escrever com vocabulário rebuscado: o importante é usar a norma culta com consistência e evitar marcas de oralidade.'
      },
      { type: 'h', text: 'C2 — Compreensão do tema e repertório' },
      {
        type: 'p',
        text: 'A banca verifica se o texto permanece no tema e se mobiliza repertório sociocultural produtivo. Citar um nome ou uma obra não basta: é preciso explicar como aquela referência contribui para a argumentação.'
      },
      { type: 'h', text: 'C3 — Projeto de texto e argumentação' },
      {
        type: 'p',
        text: 'Aqui se observa a organização das ideias: tese, progressão dos argumentos, coerência e defesa de um ponto de vista. Um texto com quatro parágrafos desconectados pode perder pontos mesmo que cada trecho esteja correto.'
      },
      { type: 'h', text: 'C4 — Coesão textual' },
      {
        type: 'p',
        text: 'Avalia o uso de conectivos, pronomes e retomadas para ligar frases e parágrafos. Use conectivos apenas quando a relação de sentido for real: somar, contrastar, explicar, concluir.'
      },
      { type: 'h', text: 'C5 — Proposta de intervenção' },
      {
        type: 'p',
        text: 'A proposta deve apresentar agente, ação, meio ou modo, finalidade ou efeito e detalhamento. Todos os elementos precisam estar articulados ao tema e ser viáveis dentro do contexto brasileiro.'
      },
      {
        type: 'note',
        title: 'Uso formativo da nota',
        text: 'Use a estimativa como pista de estudo, não como sentença. O mais útil é localizar qual competência concentra suas maiores perdas e treinar uma decisão de escrita por vez.'
      }
    ]
  },
  {
    id: 'tese-e-projeto-de-texto',
    title: 'Tese e projeto de texto: como planejar antes de escrever',
    category: 'Planejamento',
    minutes: 5,
    summary:
      'Uma tese bem formulada funciona como um mapa: ela indica o caminho que os parágrafos de desenvolvimento vão percorrer.',
    blocks: [
      {
        type: 'p',
        text: 'Muitos textos perdem força porque a tese aparece apenas como uma frase genérica. Uma tese útil tem posição clara e sinaliza os eixos que serão discutidos.'
      },
      { type: 'h', text: 'Do tema à tese' },
      {
        type: 'p',
        text: 'Transforme o tema em uma pergunta de investigação. Depois, responda a essa pergunta com uma afirmação que possa ser sustentada por argumentos. Por exemplo, em vez de escrever “o acesso à tecnologia é importante”, indique quais causas ou consequências explicam o problema.'
      },
      { type: 'h', text: 'Planeje os dois desenvolvimentos' },
      {
        type: 'p',
        text: 'Antes de começar a introdução, anote uma ideia central para cada desenvolvimento e um repertório para sustentá-la. Se os dois parágrafos apontam para a mesma causa, você provavelmente está repetindo o argumento.'
      },
      {
        type: 'list',
        items: [
          'D1: causa estrutural, histórica ou institucional.',
          'D2: consequência social, econômica ou cultural.',
          'Conclusão: proposta que responda ao problema central.'
        ]
      },
      { type: 'h', text: 'Teste de coerência' },
      {
        type: 'p',
        text: 'Leia apenas a introdução e os tópicos frasais dos desenvolvimentos. Eles formam um raciocínio previsível? Se a resposta for sim, o projeto de texto está consistente.'
      },
      {
        type: 'note',
        title: 'Pergunta de revisão',
        text: 'Seu leitor consegue dizer, depois da introdução, qual será o argumento de cada parágrafo?'
      }
    ]
  },
  {
    id: 'repertorio-produtivo',
    title: 'Repertório sociocultural que realmente argumenta',
    category: 'Repertório',
    minutes: 5,
    summary:
      'Como usar referências históricas, filosóficas, literárias e de atualidades sem transformar o texto em uma lista de citações.',
    blocks: [
      {
        type: 'p',
        text: 'Repertório é qualquer conhecimento mobilizado para fundamentar a discussão. Pode ser uma lei, um conceito sociológico, uma obra literária, um dado de pesquisa ou um acontecimento histórico. O critério principal é a produtividade: a referência precisa ajudar a explicar o problema.'
      },
      { type: 'h', text: 'Estrutura de uso' },
      {
        type: 'p',
        text: 'Evite apresentar a referência e passar direto. Uma sequência eficiente é: apresentar a fonte, explicar sua ideia ou contexto e conectar ao tema da redação.'
      },
      {
        type: 'list',
        items: [
          '“Segundo o conceito de..., ...”',
          '“A obra ... ajuda a compreender esse problema porque...”',
          '“Esse dado evidencia que..., o que explica...”'
        ]
      },
      { type: 'h', text: 'Repertório sem decorar frases prontas' },
      {
        type: 'p',
        text: 'Você não precisa memorizar dezenas de citações. Alguns conceitos bem compreendidos, como desigualdade estrutural, contrato social, invisibilidade social ou direito à cidade, podem ser adaptados a muitos temas quando você explica a relação com o problema.'
      },
      {
        type: 'note',
        title: 'Cuidado com citações soltas',
        text: 'Se a referência pudesse ser removida sem prejuízo para a frase seguinte, provavelmente ela ainda não está funcionando como argumento.'
      }
    ]
  },
  {
    id: 'coesao-e-conectivos',
    title: 'Coesão: conectivos e retomadas sem improviso',
    category: 'Coesão',
    minutes: 4,
    summary:
      'Escolha conectivos pelo sentido que você quer construir, não apenas para “enfeitar” o início dos parágrafos.',
    blocks: [
      {
        type: 'p',
        text: 'A coesão aparece quando as partes do texto estão ligadas por relações claras de sentido. Isso acontece tanto entre parágrafos quanto dentro de uma mesma frase.'
      },
      { type: 'h', text: 'Relações mais comuns' },
      {
        type: 'list',
        items: [
          'Soma: além disso, ademais, outrossim.',
          'Contraste: entretanto, no entanto, por outro lado.',
          'Causa: porque, uma vez que, visto que.',
          'Consequência: portanto, consequentemente, desse modo.',
          'Explicação: isto é, ou seja, nesse sentido.',
          'Conclusão: em síntese, portanto, dessa forma.'
        ]
      },
      { type: 'h', text: 'Retomadas' },
      {
        type: 'p',
        text: 'Pronomes e expressões nominais evitam repetições. Em vez de repetir “a desigualdade” várias vezes, você pode retomar “esse problema”, “essa exclusão” ou “tal cenário”, desde que a referência fique clara para o leitor.'
      },
      { type: 'h', text: 'Teste rápido' },
      {
        type: 'p',
        text: 'Ao revisar, cubra o conectivo e leia as duas orações. Se a relação entre elas continuar óbvia, pergunte se o conectivo escolhido realmente expressa o sentido pretendido. Conectivo inadequado prejudica mais do que conectivo ausente.'
      },
      {
        type: 'note',
        title: 'Ponto de atenção',
        text: 'Evite começar todos os parágrafos com a mesma estrutura. Varie a abertura sem perder a função argumentativa do parágrafo.'
      }
    ]
  },
  {
    id: 'proposta-de-intervencao',
    title: 'Proposta de intervenção: os cinco elementos na prática',
    category: 'Conclusão',
    minutes: 5,
    summary:
      'Como construir uma conclusão que responda ao problema, apresente uma ação viável e detalhe a proposta com clareza.',
    blocks: [
      {
        type: 'p',
        text: 'A proposta de intervenção é uma exigência da conclusão do ENEM. Ela deve estar ligada ao tema e dialogar com os problemas discutidos no desenvolvimento.'
      },
      { type: 'h', text: 'Os cinco elementos' },
      {
        type: 'list',
        items: [
          'Agente: quem vai agir (Ministério, escola, mídia, família, Estado).',
          'Ação: o que será feito.',
          'Meio ou modo: como a ação será realizada.',
          'Finalidade ou efeito: para que servirá.',
          'Detalhamento: explicação ou exemplificação de algum elemento.'
        ]
      },
      { type: 'h', text: 'Exemplo de encadeamento' },
      {
        type: 'p',
        text: 'Em vez de escrever apenas “o governo deve investir em educação”, indique qual órgão público, qual ação concreta, por qual meio, com qual objetivo e como isso será organizado. Assim, a proposta deixa de ser uma frase genérica e passa a responder ao problema apresentado.'
      },
      { type: 'h', text: 'Viabilidade e coerência' },
      {
        type: 'p',
        text: 'A proposta precisa ser possível dentro da realidade brasileira e coerente com a argumentação. Se o desenvolvimento discutiu falta de infraestrutura nas escolas, a conclusão deve retomar essa causa, e não propor uma solução desconectada.'
      },
      {
        type: 'note',
        title: 'Checklist final',
        text: 'Agente claro? Ação específica? Meio indicado? Finalidade explícita? Detalhamento presente? Se todos os itens estiverem no parágrafo, a proposta está completa.'
      }
    ]
  }
];

export const LIBRARY_BY_ID = new Map(LIBRARY_ARTICLES.map((article) => [article.id, article]));

export function getLibraryArticle(id) {
  return LIBRARY_BY_ID.get(String(id || '')) || null;
}
