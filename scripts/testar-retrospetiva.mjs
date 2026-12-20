// Confirma as contas da retrospetiva do ano (bun scripts/testar-retrospetiva.mjs):
// quando aparece, que filmes entram, os dias, as sequências, os géneros mês a
// mês e o perfil de quem vê.
import { anoDaRetrospetiva, retrospetiva, resumoCompleto } from '../public/estatisticas.js';

let falhas = 0;
function verifica(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${ok ? '' : `\n      obtido:   ${JSON.stringify(obtido)}\n      esperado: ${JSON.stringify(esperado)}`}`);
}

const LX = 'Europe/Lisbon';

// ——— Quando aparece ———
verifica('30 de novembro: ainda não', anoDaRetrospetiva(Date.parse('2026-11-30T22:00:00Z'), LX), null);
verifica('1 de dezembro: a do ano', anoDaRetrospetiva(Date.parse('2026-12-01T00:30:00Z'), LX), 2026);
verifica('20 de dezembro: a do ano', anoDaRetrospetiva(Date.parse('2026-12-20T12:00:00Z'), LX), 2026);
verifica('janeiro: ainda a do ano que acabou', anoDaRetrospetiva(Date.parse('2027-01-20T12:00:00Z'), LX), 2026);
verifica('fevereiro: já não', anoDaRetrospetiva(Date.parse('2027-02-01T10:00:00Z'), LX), null);
verifica('o fuso conta (já é dezembro em Tóquio)', anoDaRetrospetiva(Date.parse('2026-11-30T16:00:00Z'), 'Asia/Tokyo'), 2026);

// ——— Os filmes do ano ———
// Filmes como os de lerBiblioteca, completados com o Cinemeta por resumoCompleto.
let n = 0;
const metas = {};
function filme(quando, { g = ['Drama'], d = ['Realizador A'], a = 2010, r = 7, m = 100, vezes = 1, lote = false } = {}) {
  const id = `tt${String(++n).padStart(7, '0')}`;
  metas[id] = { n: `Filme ${n}`, a, g, d, c: ['Ator X'], p: ['Portugal'], r, m };
  const ms = Date.parse(quando);
  return { id, nome: id, vezes, quando: lote ? null : ms, dataStremio: lote ? ms : undefined, adicionado: ms, duracao: m * 60000, tempoReal: m * 60000 * vezes };
}

const vistos = [
  filme('2026-01-01T21:00:00Z', { g: ['Drama', 'Crime'] }),                 // 1 de janeiro
  filme('2026-03-01T21:00:00Z', { g: ['Comedy'], a: 1959, r: 8.5 }),        // três dias seguidos
  filme('2026-03-02T21:00:00Z', { g: ['Comedy'], d: ['Realizador B'] }),
  filme('2026-03-03T15:00:00Z', { g: ['Drama'], vezes: 3, r: 6, m: 180 }),  // o mais revisto
  filme('2026-03-03T21:00:00Z', { g: ['Horror'], a: 2026, r: 5.1, m: 85 }), // o mesmo dia
  filme('2026-12-31T23:30:00Z', { g: ['Drama'] }),                          // 31 de dezembro
  filme('2025-06-01T21:00:00Z'),                                            // do ano anterior
  filme('2025-07-01T21:00:00Z'),
  filme('2026-05-05T10:00:00Z', { lote: true }),                            // marcado em lote
];
resumoCompleto(vistos, metas, { fuso: LX });
const r = retrospetiva(vistos, 2026, { fuso: LX });

verifica('filmes do ano', r.total, 6);
verifica('filmes do ano anterior', r.anterior, 2);
verifica('marcados em lote, à parte', r.emLote, 1);
verifica('2026 tem 365 dias, começa a uma quinta', [r.diasNoAno, r.primeiroDia], [365, 3]);
verifica('1 de janeiro é o dia 0', r.porDia[0].length, 1);
verifica('31 de dezembro é o último', r.porDia[364].length, 1);
verifica('o acumulado acaba no total', r.acumulado[364], 6);
verifica('o acumulado do ano anterior', r.acumuladoAnterior[r.acumuladoAnterior.length - 1], 2);
verifica('dia mais cheio: 3 de março, 2 filmes', [r.diaMaisCheio.dia, r.diaMaisCheio.filmes.length], [61, 2]);
verifica('sequência: 3 dias a partir de 1 de março', r.sequencia, { dias: 3, inicio: 59 });
verifica('dias com filmes', r.diasComFilmes, 5);
verifica('mês favorito: março', r.mesFavorito, 2);
verifica('géneros', r.generos.map((x) => [x.nome, x.filmes.length]), [['Drama', 3], ['Comedy', 2], ['Crime', 1], ['Horror', 1]]);
verifica('drama mês a mês', r.generosPorMes[0].meses, [1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
verifica('realizadores', r.realizadores.map((x) => [x.nome, x.filmes.length]), [['Realizador A', 5], ['Realizador B', 1]]);
verifica('mais antigo e mais novo', [r.maisAntigo.ano, r.maisNovo.ano], [1959, 2026]);
verifica('melhor e pior nota', [r.melhor.nota, r.pior.nota], [8.5, 5.1]);
verifica('mais longo e mais curto', [r.maisLongo.minutos, r.maisCurto.minutos], [180, 85]);
verifica('horas: cada filme uma vez', r.minutos, 100 * 3 + 180 + 85 + 100);
verifica('filme do ano: o mais revisto', r.filmeDoAno.nome, 'Filme 4');
verifica('nomes do Cinemeta', r.filmes[0].nome, 'Filme 1');

// O fuso: às 23:30 UTC de 31 de dezembro já é 2027 em Tóquio.
const tokyo = retrospetiva(vistos, 2026, { fuso: 'Asia/Tokyo' });
verifica('noutro fuso, o último filme passa para 2027', tokyo.total, 5);

// ——— O perfil ———
const perfilDe = (lista) => {
  resumoCompleto(lista, metas, { fuso: LX });
  return retrospetiva(lista, 2026, { fuso: LX }).perfil;
};
verifica('perfil: noite', perfilDe([
  filme('2026-02-02T23:00:00Z'), filme('2026-04-08T23:30:00Z'), filme('2026-06-10T01:00:00Z'), filme('2026-09-15T15:00:00Z'),
]), 'noite');
verifica('perfil: fim de semana', perfilDe([
  filme('2026-02-07T15:00:00Z'), filme('2026-02-14T15:00:00Z'), filme('2026-03-08T15:00:00Z'), filme('2026-03-11T15:00:00Z'),
]), 'fim_de_semana');
verifica('perfil: maratona', perfilDe([
  filme('2026-02-02T10:00:00Z'), filme('2026-02-02T13:00:00Z'), filme('2026-02-02T16:00:00Z'), filme('2026-05-12T19:00:00Z'),
]), 'maratona');
verifica('perfil: clássicos', perfilDe([
  filme('2026-02-03T19:00:00Z', { a: 1950 }), filme('2026-04-09T19:00:00Z', { a: 1962 }), filme('2026-06-17T19:00:00Z', { a: 2001 }),
]), 'classicos');
verifica('perfil: estreias', perfilDe([
  filme('2026-02-03T19:00:00Z', { a: 2026 }), filme('2026-04-09T19:00:00Z', { a: 2025 }), filme('2026-06-17T19:00:00Z', { a: 2001 }),
]), 'estreias');
verifica('perfil: eclético', perfilDe([
  filme('2026-02-03T19:00:00Z'), filme('2026-04-09T19:00:00Z'), filme('2026-06-17T19:00:00Z'),
]), 'ecletico');

// Um ano sem filmes não rebenta.
const vazio = retrospetiva([], 2026, { fuso: LX });
verifica('ano vazio', [vazio.total, vazio.filmeDoAno, vazio.perfil, vazio.diaMaisCheio], [0, null, 'ecletico', null]);

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
