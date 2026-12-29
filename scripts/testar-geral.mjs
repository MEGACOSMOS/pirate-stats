// As estatísticas gerais, com filmes e séries juntos (bun scripts/testar-geral.mjs):
// cada série conta como um título, na data em que foi vista pela última vez. E o
// que se aproveita dos detalhes do Cinemeta, que vêm com nomes de várias origens, e
// da Wikidata, que confirma os anos e os países.
import { resumoCompleto, resumoSeries, resumoGeral, resumirMeta, anoEPaises, minutos } from '../public/estatisticas.js';

let falhas = 0;
function verifica(nome, obtido, esperado) {
  const [a, b] = [JSON.stringify(obtido), JSON.stringify(esperado)];
  const certo = a === b;
  if (!certo) falhas++;
  console.log(`${certo ? 'ok   ' : 'FALHA'} ${nome}${certo ? '' : ` — obtido ${a}, esperado ${b}`}`);
}

const LX = 'Europe/Lisbon';
const ms = (d) => (d ? Date.parse(d) : null);
const filme = (id, quando, vezes = 1) => ({ id, nome: id, vezes, quando: ms(quando), adicionado: ms(quando), duracao: 0, tempoReal: 0 });
const serie = (id, episodios, quando) => ({ id, tipo: 'series', nome: id, episodios, quando: ms(quando), adicionado: ms(quando), duracao: 0, leituras: [{ episodios, quando: ms(quando), datas: null }] });
const metas = {
  f1: { a: 1994, g: ['Drama', 'Crime'], d: ['Ana'], c: ['Rui', 'Eva'], p: ['Portugal'], r: 9, m: 100 },
  f2: { a: 2010, g: ['Comedy'], d: ['Ana'], c: ['Eva'], p: ['France'], r: 7, m: 90 },
  f3: { a: 2015, g: ['Comedy'], d: ['Zé'], c: [], p: ['France'], r: 5, m: 80 },
  s1: { a: 2008, g: ['Drama'], d: [], c: ['Rui'], p: ['Portugal'], r: 8, m: 50 },
  s2: { a: 2019, g: ['Drama', 'Comedy'], c: ['Rui'], p: ['Spain'], m: 25 },
};
const vistos = [filme('f1', '2026-03-06T21:00:00Z', 4), filme('f2', '2025-05-02T20:00:00Z'), filme('f3', null)];
const series = [serie('s1', 62, '2026-03-07T21:30:00Z'), serie('s2', 200, null)];
const opcoes = { fuso: LX, agora: ms('2026-12-28T12:00:00Z') };
const r = resumoCompleto(vistos, metas, opcoes);
const rs = resumoSeries(series, metas);
const g = resumoGeral(vistos, rs.lista, opcoes);

verifica('títulos: 3 filmes e 2 séries', [g.titulos.length, g.titulos.filter((x) => x.tipo === 'series').length], [5, 2]);
verifica('do mais recente para o mais antigo, com os sem data no fim', g.titulos.map((x) => x.id), ['s1', 'f1', 'f2', 'f3', 's2']);
verifica('géneros: uma série de 62 episódios conta 1', g.generos, [['Comedy', 3], ['Drama', 3], ['Crime', 1]]);
verifica('décadas', g.decadas, [[1990, 1], [2000, 1], [2010, 3]]);
verifica('atores de filmes e séries', g.atores, [['Rui', 3], ['Eva', 2]]);
verifica('realizadores', g.realizadores, [['Ana', 2], ['Zé', 1]]);
verifica('países', g.paises, [['France', 2], ['Portugal', 2], ['Spain', 1]]);
verifica('nota média dos que têm nota', g.notaMedia, (9 + 7 + 5 + 8) / 4);
verifica('por mês', [...g.porMes], [['2025-05', 1], ['2026-03', 2]]);
verifica('por ano, e este ano', [[...g.porAno], g.esteAno, g.anoAtual], [[[2025, 1], [2026, 2]], 2, 2026]);
verifica('por dia da semana', g.porSemana, [0, 0, 0, 0, 2, 1, 0]);
verifica('por hora, no fuso de quem vê', [g.porHora[21], g.porHora.reduce((a, b) => a + b, 0)], [3, 3]);
verifica('sem data certa: um filme e uma série', g.semData, 2);
verifica('os números só dos filmes não mudam', [r.total, r.generos, r.semData, r.notaMedia, r.maisRevistos.map((f) => f.id)], [3, [['Comedy', 2], ['Crime', 1], ['Drama', 1]], 1, 7, ['f1']]);
verifica('e os episódios também não', [rs.total, rs.episodios], [2, 262]);
const so = resumoGeral([], rs.lista, opcoes);
verifica('só com séries', [so.titulos.length, so.generos[0], so.notaMedia], [2, ['Drama', 2], 8]);
const nada = resumoGeral([], [], opcoes);
verifica('sem nada', [nada.titulos, nada.generos, nada.notaMedia, nada.semData], [[], [], null, 0]);

// Uma série vista duas vezes conta as horas das duas; os episódios, uma.
const duas = resumoSeries([{ ...serie('s1', 62, null), vezes: 2, tempoReal: 5 }, { ...serie('s2', 10, null), tempoReal: 7 }], metas);
verifica('horas de uma série revista', [duas.episodios, duas.minutos, duas.tempoReal], [72, 62 * 50 * 2 + 10 * 25, 12]);

// ——— Os detalhes do Cinemeta ———
verifica('durações', ['142 min', '2h 22min', '57S min', '95', 'N/A', null].map(minutos), [142, 142, 57, 95, 0, 0]);
const m1 = resumirMeta({
  name: 'Ocean&apos;s &amp; Co', year: '2004–', runtime: '100 min', imdbRating: '7.5', director: ['Jack O&apos;Connell', 'Jack O&#39;Connell'],
  cast: ['A', 'B', 'A', 'C', 'D', 'E', 'F', 'G'], genres: ['Science Fiction', 'Sci-Fi', 'TV Movie', 'Drama'], country: 'USA, United States, UK, Czechia',
});
verifica('nomes sem entidades de HTML', [m1.n, m1.d], ["Ocean's & Co", ["Jack O'Connell"]]);
verifica('o mesmo género e o mesmo país contam uma vez', [m1.g, m1.p], [['Sci-Fi', 'Drama'], ['United States', 'United Kingdom', 'Czech Republic']]);
verifica('elenco sem repetidos, ano, nota e duração', [m1.c, m1.a, m1.r, m1.m], [['A', 'B', 'C', 'D', 'E', 'F'], 2004, 7.5, 100]);
verifica('os géneros de séries do TMDB', resumirMeta({ genres: ['Sci-Fi & Fantasy', 'Action & Adventure', 'War & Politics', 'Kids', 'Soap'] }).g, ['Sci-Fi', 'Fantasy', 'Action', 'Adventure', 'War', 'Family', 'Soap']);
const episodios = (n, extra = []) => [...Array.from({ length: n }, (_, i) => ({ season: 1, episode: i + 1, released: `1995-09-${24 + i}T00:00:00.000Z` })), ...extra];
verifica('minissérie com a duração de todos os episódios juntos', resumirMeta({ runtime: '327 min', videos: episodios(6, [{ season: 0, episode: 1 }]) }).m, 55);
verifica('uma série normal fica como está', [resumirMeta({ runtime: '58 min', videos: episodios(6) }).m, resumirMeta({ runtime: '327 min' }).m], [58, 327]);
verifica('os dias de estreia dos episódios, sem os especiais', resumirMeta({ videos: episodios(2, [{ season: 0, episode: 1, released: '1990-01-01T00:00:00Z' }]) }).e, [9397, 9398]);
verifica('quantos episódios tem cada temporada, por ordem e sem os especiais',
  resumirMeta({ videos: [{ season: 0, episode: 1 }, { season: 2, episode: 1 }, ...episodios(3), { season: 2, episode: 2 }, { season: 0, episode: 2 }] }).s, [[1, 3], [2, 2]]);
verifica('um filme não tem temporadas', [resumirMeta({ name: 'F' }).s, resumirMeta({ name: 'F', videos: [] }).s], [undefined, undefined]);
verifica('sem detalhes', [resumirMeta(null), resumirMeta({}).m], [{}, undefined]);

// O ano: o mais antigo entre o do Cinemeta e o da Wikidata (w; 0 = não está lá).
const cinco = ['a', 'b', 'c', 'd', 'e'].map((id) => filme(id, null));
const antigo = resumoCompleto(cinco, { a: { a: 2004, w: 2002 }, b: { a: 1994, w: 1995 }, c: { a: 2001, w: 0 }, d: { w: 1955 }, e: { a: 1980 } }, opcoes).maisAntigo;
verifica('o ano de estreia', [cinco.map((f) => f.ano), antigo.id], [[2002, 1994, 2001, 1955, 1980], 'd']);

// Os países: dos vários do Cinemeta (p), ficam os que a Wikidata também dá (o, os códigos).
const paises = (p, o) => anoEPaises({ p, o }).paises;
verifica('só o país de origem', paises(['United States', 'Japan'], { US: 0 }), ['United States']);
const DUNE_2 = ['United States', 'Canada', 'United Arab Emirates', 'Hungary', 'Italy', 'New Zealand', 'Jordan'];
verifica('conta só no que pesa mais (Dune: Part Two não é de Itália nem do Canadá)', paises(DUNE_2, { US: 4.17, CA: 2.33, AE: 0, HU: 0, IT: 0, NZ: 1, JO: 0 }), ['United States']);
verifica('mesmo que não seja o primeiro da lista (Fargo não é inglês)', paises(['United Kingdom', 'United States'], { GB: 2.5, US: 4.89 }), ['United States']);
verifica('nunca em mais de um', paises(['France', 'Germany', 'Italy'], { FR: 3, DE: 3, IT: 3 }), ['France']);
verifica('o primeiro do Cinemeta ganha se for por pouco, e só se for por pouco', [paises(['Denmark', 'United Kingdom'], { GB: 2, DK: 1.8 }), paises(['Germany', 'United States'], { DE: 1, US: 3.25 }), paises(['Italy', 'France'], { FR: 0, IT: 0 })], [['Denmark'], ['United States'], ['Italy']]);
verifica('sem nenhum em comum, fica o primeiro', paises(['France', 'Belgium', 'Italy'], { DE: 0 }), ['France']);
verifica('se a Wikidata não o conhecer ou não responder, também', [paises(['France', 'Belgium'], {}), paises(['France', 'Belgium', 'Italy'])], [['France'], ['France']]);
verifica('o que a versão 1.12 guardava (só os códigos) não conta', paises(['France', 'Belgium', 'Italy'], ['IT']), ['France']);
verifica('um só país fica como está', paises(['Japan'], { US: 0 }), ['Japan']);
verifica('se o Cinemeta não disser nenhum, vale a Wikidata', [paises([], { US: 0 }), paises(undefined, { JP: 3, Q22: 0 }), paises([], {}), paises()], [['United States'], ['Japan'], [], []]);
verifica('o mesmo país com dois nomes é um só', [paises(['USA', 'United States']), paises(['Occupied Palestinian Territory']), paises(['Czechia'])], [['United States'], ['Palestine'], ['Czech Republic']]);
verifica('os que já não existem, e um que não está na nossa lista', [paises(['West Germany', 'France'], { DE: 0 }), paises(['Soviet Union', 'Italy'], { SU: 0 }), paises(['Namibia', 'Italy'], { NA: 0 }), paises([], { NA: 0 })], [['West Germany'], ['Soviet Union'], ['Namibia'], ['Namibia']]);
const comPaises = { f1: { p: ['United States', 'Japan'], o: { US: 0 } }, s1: { p: ['Canada', 'Japan'], o: { CA: 2, FR: 0 } }, f2: { p: ['Japan'], o: { JP: 0 } } };
const f12 = ['f1', 'f2'].map((id) => filme(id, null));
resumoCompleto(f12, comPaises, opcoes);
verifica('o gráfico dos países, com filmes e séries', resumoGeral(f12, resumoSeries([serie('s1', 1, null)], comPaises).lista, opcoes).paises, [['Canada', 1], ['Japan', 1], ['United States', 1]]);

// ——— As principais estatísticas das séries ———
const ids = (x) => ['melhor', 'pior', 'maisLongo', 'maisCurto', 'maisAntigo'].map((k) => x[k]?.id ?? null);
const dias = (quantos, primeiro = 0) => Array.from({ length: quantos }, (_, i) => primeiro + i);
const hoje = opcoes.agora / 86400000;
const cincoSeries = resumoSeries([serie('b', 9, null), serie('d', 8, null), serie('e', 7, null), serie('a', 5, null), serie('c', 3, null)], {
  a: { a: 2008, r: 9.5, m: 49, e: dias(20) },
  b: { a: 1999, r: 8, m: 22, e: [...dias(20), ...dias(30, hoje + 1)] }, // 30 por estrear
  c: { a: 2019, r: 9.5, m: 60, e: dias(6) },
  d: { a: 2021 }, // sem nota, e sem se saber quantos episódios tem
  e: { a: 2020, r: 9, e: dias(6) }, // vistos mais do que os que o Cinemeta conhece
}, opcoes.agora);
verifica('melhor, pior, mais longa, mais curta e mais antiga', ids(cincoSeries), ['a', 'b', 'a', 'c', 'b']);
verifica('o tamanho são os episódios que já estrearam', cincoSeries.lista.map((s) => [s.id, s.aoTodo]), [['b', 20], ['d', 0], ['e', 7], ['a', 20], ['c', 6]]);
verifica('sem séries, não há nenhuma', ids(resumoSeries([], {})), [null, null, null, null, null]);
verifica('as dos filmes são pela duração', ids(r), ['f1', 'f3', 'f1', 'f3', 'f1']);

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
