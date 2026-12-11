// Textos do painel de atalhos (?).
export const HELP = {
  editor: [
    ['Linha rápida', [
      [':', 'abre; Enter aplica e continua, Esc sai'], ['Tab', 'completa nomes'],
      ['a>b a<>b', 'seta, ida e volta'], ['a>b,c,(d)', 'vários; (d) é banco'],
      ['>b', 'sai do bloco atual'], [':w :q', 'salva, volta ao início'],
    ]],
    ['Andar', [
      ['h j k l', 'bloco vizinho'], ['f', '+ letras: pula para o bloco'],
      ['/', 'busca pelo nome'], ['- Enter', 'grupo em volta, voltar ao bloco'],
    ]],
    ['Editar', [
      ['o O a', 'novo bloco depois, antes, solto'], ['i', 'renomeia'],
      ['c x', '+ letras: conecta, desconecta'], ['e', '+ letras: texto da seta'],
      ['t', '+ letras: seta tracejada ou contínua'], ['b', '+ letras: seta para um ou dois lados'],
      ['s', 'muda a forma'], ['dd', 'apaga'], ['u Ctrl+r', 'desfaz, refaz'], ['Tab', 'ao digitar o nome: cria o próximo'],
    ]],
    ['Grupos', [['V', 'seleciona; Espaço tira, d apaga'], ['gs gu', 'agrupa, desfaz o grupo']]],
    ['Desenho', [
      ['gr', 'gira horizontal/vertical'], ['zi zo zz', 'zoom mais, menos, normal'],
      ['yy', 'copia como Mermaid'], ['Espaço ff', 'página inicial'],
    ]],
  ],
  home: [
    ['Andar', [['h j k l', 'entre desenhos e pastas'], ['Enter', 'abre o desenho'], ['za', 'abre ou fecha a pasta'], ['/', 'filtra; Esc limpa']]],
    ['Organizar', [['a', 'novo desenho na pasta'], ['A', 'nova pasta'], ['r', 'renomeia'], ['m', '+ letra: move para outra pasta'],
      ['d', 'apaga (vai para a lixeira)'], ['I', 'importa diagramas Mermaid']]],
  ],
};
