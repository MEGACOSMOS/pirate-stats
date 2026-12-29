// Confirma as contas da retrospetiva do ano (bun scripts/testar-retrospetiva.mjs):
// quando aparece, que filmes e episódios entram, o género, o filme e a série
// mais vistos, os meses, as caras, os países, a idade de cinema e o perfil de quem vê.
import { anoDaRetrospetiva, retrospetiva, resumoCompleto, resumoSeries } from '../public/estatisticas.js';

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
verifica('por ordem, com os nomes do Cinemeta', r.filmes.map((f) => f.nome), ['Filme 1', 'Filme 2', 'Filme 3', 'Filme 4', 'Filme 5', 'Filme 6']);
verifica('género mais visto', r.generos.map((x) => [x.nome, x.filmes.length]), [['Drama', 3], ['Comedy', 2], ['Crime', 1], ['Horror', 1]]);
verifica('filme mais visto', r.maisVistos.map((f) => [f.nome, f.vezes]), [['Filme 4', 3]]);
verifica('os do ano para a imagem: o mais visto e depois os de melhor nota', r.top.slice(0, 2).map((f) => f.nome), ['Filme 4', 'Filme 2']);
verifica('horas: cada filme uma vez', r.minutos, 100 * 3 + 180 + 85 + 100);
verifica('sem séries', [r.series, r.episodios], [[], 0]);
verifica('os filmes de cada mês', r.meses, [1, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
verifica('os do ano anterior, para comparar', r.anoAntes, 2);
verifica('os dias seguidos com filmes', r.sequencia, 3);
verifica('o ator e o realizador de mais títulos', [r.ator, r.realizador], [['Ator X', 6], ['Realizador A', 5]]);
verifica('os países', r.paises, [['Portugal', 6]]);
verifica('a idade de cinema: 18 anos quando estreou o título do meio (1959, 2010 ×4, 2026)', r.idade, { meio: 2010, idade: 34 });
verifica('sem ninguém em dois títulos não há caras', [retrospetiva(vistos.slice(0, 1), 2026, { fuso: LX })].map((x) => [x.ator, x.realizador, x.idade]), [[null, null, null]]);
verifica('sem filmes revistos não há filme mais visto', retrospetiva(vistos.filter((f) => f.vezes === 1), 2026, { fuso: LX }).maisVistos, []);

// ——— As séries do ano ———
const quando = (d) => Date.parse(d);
const series = [
  // Do Stremio: uma só data, conta com todos os episódios.
  { id: 'ttA', nome: 'Série A', episodios: 10, quando: quando('2026-04-01T21:00:00Z'), duracao: 0, leituras: [{ episodios: 10, quando: quando('2026-04-01T21:00:00Z'), datas: null }] },
  { id: 'ttB', nome: 'Série B', episodios: 60, quando: quando('2025-04-01T21:00:00Z'), duracao: 0, leituras: [{ episodios: 60, quando: quando('2025-04-01T21:00:00Z'), datas: null }] },
  // Do Nuvio: só os episódios vistos no ano.
  { id: 'ttC', nome: 'Série C', episodios: 3, quando: quando('2026-01-02T21:00:00Z'), duracao: 0,
    leituras: [{ episodios: 3, quando: quando('2026-01-02T21:00:00Z'), datas: ['2025-12-30T21:00:00Z', '2026-01-01T21:00:00Z', '2026-01-02T21:00:00Z'].map(quando) }] },
];
const rs = resumoSeries(series, { ttA: { g: ['Comedy'], m: 30 }, ttB: { g: ['Horror'], m: 50 }, ttC: { g: ['Comedy', 'Crime'], m: 20 } });
verifica('todas as séries', [rs.total, rs.episodios, rs.minutos], [3, 73, 10 * 30 + 60 * 50 + 3 * 20]);
const comSeries = retrospetiva(vistos, 2026, { fuso: LX, series });
verifica('série mais vista e episódios do ano', [comSeries.series.map((x) => [x.nome, x.episodiosAno]), comSeries.episodios], [[['Série A', 10], ['Série C', 2]], 12]);
verifica('as séries contam para o género', comSeries.generos.slice(0, 2).map((x) => [x.nome, x.filmes.length, x.series.length]), [['Comedy', 2, 2], ['Drama', 3, 0]]);
verifica('e para as horas', comSeries.minutos - r.minutos, 10 * 30 + 2 * 20);
const soSeries = retrospetiva([], 2026, { fuso: LX, series });
verifica('um ano só com séries', [soSeries.total, soSeries.episodios, soSeries.generos[0].nome, soSeries.maisVistos, soSeries.perfil], [0, 12, 'Comedy', [], null]);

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

verifica('com 2 filmes não há perfil', perfilDe([filme('2026-02-03T19:00:00Z'), filme('2026-04-09T19:00:00Z')]), null);

// O gráfico: quanto há de cada perfil (1 = o bastante para ser esse).
const noites = [filme('2026-02-02T23:00:00Z', { a: 1970 }), filme('2026-04-08T23:30:00Z'), filme('2026-06-10T15:00:00Z'), filme('2026-09-15T15:00:00Z')];
resumoCompleto(noites, metas, { fuso: LX });
verifica('os traços do perfil', retrospetiva(noites, 2026, { fuso: LX }).tracos.map((x) => [x.nome, Math.round(x.valor * 100)]),
  [['noite', 100], ['fim_de_semana', 0], ['maratona', 33], ['classicos', 71], ['estreias', 0]]);
verifica('sem perfil não há traços', soSeries.tracos, []);

// Um ano sem nada não rebenta.
const vazio = retrospetiva([], 2026, { fuso: LX });
verifica('ano vazio', [vazio.total, vazio.episodios, vazio.generos, vazio.maisVistos, vazio.perfil, vazio.ator, vazio.paises, vazio.idade, vazio.sequencia], [0, 0, [], [], null, null, [], null, 0]);

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
