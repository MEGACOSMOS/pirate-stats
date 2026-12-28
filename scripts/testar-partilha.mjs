// Confirma os links de partilha (bun scripts/testar-partilha.mjs): o que se lê de
// um link dá as mesmas estatísticas que o painel de quem o fez, um link estragado
// dá erro, e não vai nada que não deva ir.
import DEMO from '../src/demo.json';
import { lerBiblioteca, lerSeries, lerSeriesComDatas, juntarContas, acertarVezes, resumoCompleto, resumoSeries, retrospetiva } from '../public/estatisticas.js';
import { criarPartilha, lerPartilha, ePartilha, LINK_COMPRIDO } from '../public/partilhar.js';

let falhas = 0;
const certo = (nome, bom, detalhe = '') => { if (!bom) falhas++; console.log(`${bom ? 'ok   ' : 'FALHA'} ${nome}${bom || !detalhe ? '' : ` — ${detalhe}`}`); };
const igual = (nome, a, b) => certo(nome, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)?.slice(0, 200)} ≠ ${JSON.stringify(b)?.slice(0, 200)}`);

const AGORA = Date.parse('2026-12-28T20:40:00Z');
const GENEROS = ['Drama', 'Comedy', 'Crime', 'Sci-Fi'];
const metasDe = (lista) => Object.fromEntries(lista.map((x, i) => [x.id, { n: x.nome, a: 1950 + ((i * 7) % 76), g: [GENEROS[i % 4]], d: [`R${i % 5}`], c: [`A${i % 6}`], p: ['France'], r: 6 + (i % 30) / 10, m: 80 + (i % 60) }]));

// Tudo o que o painel mostra, em texto, para comparar os dois lados.
const Q = (f) => f && [f.id, f.nome, f.vezes];
function retrato({ vistos, series }, metas, fuso, agora) {
  const r = resumoCompleto(vistos, metas, { fuso, agora });
  const rs = resumoSeries(series, metas);
  const anos = [2024, 2025, 2026].map((ano) => {
    const a = retrospetiva(vistos, ano, { fuso, series: rs.lista });
    return [a.total, a.episodios, a.minutos, a.perfil, a.tracos.map((x) => x.valor.toFixed(6)), a.series.map((s) => [s.id, s.episodiosAno]).sort(), a.generos.map((g) => [g.nome, g.filmes.length, g.series.length])];
  });
  return {
    total: r.total, vezes: r.vezesTotal, revistos: r.revistos, semData: r.semData, tempo: Math.round((r.tempoReal + rs.tempoReal) / 60000), esteAno: r.esteAno,
    porMes: [...r.porMes], porAno: [...r.porAno], porSemana: r.porSemana, porHora: r.porHora, generos: r.generos, decadas: r.decadas,
    realizadores: r.realizadores, atores: r.atores, paises: r.paises, nota: r.notaMedia?.toFixed(6), minutos: r.minutosVistos,
    longo: r.maisLongo?.minutos, curto: r.maisCurto?.minutos,
    // Em separado, para o filtro de filmes e séries
    tempos: [r, rs].map((x) => Math.round(x.tempoReal / 60000)), desdes: [r, rs].map((x) => x.desde && new Date(x.desde).toLocaleDateString('en-CA', { timeZone: fuso })),
    filmes: vistos.map(Q).sort(), em: vistos.map((f) => [f.id, [...(f.em || [])].sort(), f.app]).sort(),
    series: rs.lista.map((s) => [s.id, s.nome, s.episodios, s.minutos, s.vezes]).sort(), episodios: rs.episodios, minutosSeries: rs.minutos, anos,
  };
}
const minutosDasSeries = (lido, metas) => { resumoSeries(lido.series, metas); return lido; };

function idaEVolta(nome, lido, { metas, fuso, modo = 'conta', quem = '' }) {
  acertarVezes(lido.vistos, metas);
  const antes = retrato(lido, metas, fuso, AGORA);
  const link = criarPartilha(lido, { metas, fuso, modo, nome: quem, agora: AGORA });
  const p = lerPartilha(`#${link}`);
  const depois = retrato(p.lido, metas, 'UTC', p.criado);
  for (const k of Object.keys(antes)) {
    if (JSON.stringify(antes[k]) !== JSON.stringify(depois[k])) certo(`${nome}: ${k}`, false, `${JSON.stringify(antes[k])?.slice(0, 160)} ≠ ${JSON.stringify(depois[k])?.slice(0, 160)}`);
  }
  certo(`${nome}: as mesmas estatísticas (${lido.vistos.length} filmes, ${lido.series.length} séries, link de ${link.length + 27} carateres)`, JSON.stringify(antes) === JSON.stringify(depois));
  igual(`${nome}: modo e nome`, [p.modo, p.nome, p.porSeparar], [modo, quem, false]);
  return link;
}

// 1. O exemplo, com vários fusos (incluindo os de meia hora e de 45 minutos).
const lerDemo = async () => ({ ...lerBiblioteca(DEMO), series: await lerSeries(DEMO) });
{
  const base = await lerDemo();
  const metas = metasDe([...base.vistos, ...base.series]);
  for (const fuso of ['Europe/Lisbon', 'America/New_York', 'Asia/Kolkata', 'Asia/Kathmandu', 'Pacific/Auckland']) {
    idaEVolta(`exemplo em ${fuso}`, minutosDasSeries(await lerDemo(), metas), { metas, fuso, quem: 'Zé Ñandú 🏴‍☠️' });
  }
  // Sem o Cinemeta: os nomes e as durações têm de ir no link.
  idaEVolta('exemplo sem Cinemeta', minutosDasSeries(await lerDemo(), {}), { metas: {}, fuso: 'Europe/Lisbon' });

  const lido = minutosDasSeries(await lerDemo(), metas);

  // O que ficou a meio não vai, nem o fuso.
  const claro = atob(criarPartilha(lido, { metas, fuso: 'Asia/Kathmandu', agora: AGORA }).slice(2).replace(/-/g, '+').replace(/_/g, '/'));
  certo('não leva o fuso horário', !/Kathmandu|Asia/.test(claro));
  certo('não leva os filmes a meio', lerPartilha(criarPartilha({ ...lido, porAcabar: [lido.vistos[0]] }, { metas, agora: AGORA })).lido.porAcabar.length === 0);

  // Links estragados: cortados em qualquer ponto ou com uma letra trocada.
  const link = criarPartilha(lido, { metas, nome: 'Ana', agora: AGORA });
  const abre = (x) => { try { lerPartilha(x); return true; } catch { return false; } };
  let cortados = 0;
  for (let n = 2; n < link.length; n++) if (abre(link.slice(0, n))) cortados += 1;
  certo('um link cortado dá erro', cortados === 0, `${cortados} cortes aceites`);
  let trocados = 0;
  for (let n = 2; n < link.length - 1; n++) if (abre(link.slice(0, n) + (link[n] === 'A' ? 'B' : 'A') + link.slice(n + 1))) trocados += 1;
  certo('um link com uma letra trocada dá erro', trocados === 0, `${trocados} trocas aceites`);
  certo('lixo a seguir ao link não estraga', abre(`#${link}&utm_source=x`));
  for (const x of ['#p=', '#p=AAAA', '#p=%%%', `#p=${'A'.repeat(400)}`, `#p=${'_'.repeat(400)}`]) certo(`recusa ${x.slice(0, 12)}`, !abre(x));
  certo('reconhece só os links de partilha', ePartilha('#p=abc') && !ePartilha('#filmes') && !ePartilha('') && !ePartilha('#retrospetiva'));
}

// Os links feitos até à versão 1.8.0 continuam a abrir (dois filmes, 601 min a dar, e uma série).
{
  const { modo, nome, lido } = lerPartilha('#p=EB5985X50OjjQW5hhFkQHeMJkAAaYTVrCQgB__byiGq1ELxQlRw');
  igual('link antigo: nome e títulos', [modo, nome, lido.vistos.map((f) => [f.id, f.vezes]), lido.series.map((s) => [s.id, s.episodios, s.vezes])],
    ['conta', 'Ana', [['tt0111161', 3], ['tt0068646', 1]], [['tt0903747', 62, 0]]]); // 0: não se sabe quantas vezes
  igual('link antigo: datas', [lido.vistos[0].quando, lido.series[0].quando], [Date.parse('2026-03-01T22:00:00Z'), Date.parse('2026-02-18T22:00:00Z')]);
  const tempo = (x) => [...x.vistos, ...x.series].reduce((s, t) => s + (t.tempoReal || 0), 0) / 60000;
  igual('link antigo com séries: o tempo a dar era só o dos filmes, não se mostra', tempo(lido), 0);
  igual('link antigo só com filmes: o tempo a dar serve', tempo(lerPartilha('#p=EB5985X50OjjQW5hhFkQHeMJkAAaYTVrCQAA6gM').lido), 601);
}
// E os da 1.9.0, com o tempo a dar e a data mais antiga dos filmes e das séries juntos (os mesmos títulos, a série vista duas vezes).
{
  const { nome, porSeparar, lido } = lerPartilha('#p=IB5985X90WFDQW5htBUQHeMJkAAaYTVrGQgB__byiGq1MQvFY1s');
  igual('link da 1.9.0: nome e títulos', [nome, lido.vistos.map((f) => [f.id, f.vezes]), lido.series.map((s) => [s.id, s.episodios, s.vezes])],
    ['Ana', [['tt0111161', 3], ['tt0068646', 1]], [['tt0903747', 62, 2]]]);
  const totais = (x) => { const r = resumoCompleto(x.vistos, {}, { agora: AGORA }); return [(r.tempoReal + resumoSeries(x.series).tempoReal) / 60000, new Date(r.desde).toISOString().slice(0, 10)]; };
  igual('link da 1.9.0: o total e a data são dos dois juntos', [porSeparar, ...totais(lido)], [true, 3 * 142 + 175 + 62 * 2 * 49, '2023-02-10']);
  const so = lerPartilha('#p=IB5985X90WFAhFkQHeMJkAAaYTVrGQAA5bw');
  igual('link da 1.9.0 só com filmes: não há nada por separar', [so.porSeparar, ...totais(so.lido)], [false, 3 * 142 + 175, '2023-02-10']);
}

// 2. O Nuvio (com a data de cada episódio) e as duas contas juntas.
{
  const d = (s) => Date.parse(s);
  const filme = (id, nome, quando, vezes = 1) => ({ _id: id, name: nome, type: 'movie', _ctime: '2023-02-10T10:00:00Z', state: { timesWatched: vezes, lastWatched: quando, duration: 6000000, overallTimeWatched: 6000000 * vezes } });
  const stremio = {
    ...lerBiblioteca([filme('tt0111161', 'Um', '2026-03-01T23:30:00Z', 3), filme('tt0000012', 'Muito antigo', '2025-12-31T23:50:00Z'), filme('kitsu:12<b>', 'Outro <i>catálogo</i>', '2026-05-05T21:00:00Z')]),
    series: await lerSeries([{ _id: 'tt0903747', name: 'Série', type: 'series', _ctime: '2024-01-01T10:00:00Z', state: { timesWatched: 12, lastWatched: '2025-06-01T20:00:00Z', duration: 2700000 } }]),
  };
  const nuvio = {
    ...lerBiblioteca([filme('tt0111161', 'Um', '2026-04-01T22:30:00Z'), filme('tt15398776', 'Dois', '2026-08-01T21:00:00Z')]),
    series: lerSeriesComDatas([
      { id: 'tt0903747', nome: 'Série', poster: null, adicionado: d('2024-01-01T10:00:00Z'), duracao: 2700000, datas: [d('2024-12-31T23:30:00Z'), d('2025-01-02T20:00:00Z'), d('2026-01-03T20:00:00Z'), d('2026-01-04T20:00:00Z')] },
      { id: 'tt0944947', nome: 'Só no Nuvio', poster: null, adicionado: null, duracao: 0, datas: [d('2026-02-03T20:00:00Z'), null, null] },
    ]),
  };
  const metas = metasDe([...stremio.vistos.filter((f) => f.id.startsWith('tt')), ...nuvio.vistos, ...stremio.series, ...nuvio.series]);
  const copia = (x) => structuredClone(x);
  idaEVolta('só Nuvio', minutosDasSeries(copia(nuvio), metas), { metas, fuso: 'Europe/Lisbon', modo: 'nuvio' });
  idaEVolta('Stremio e Nuvio juntos', minutosDasSeries(juntarContas(copia({ stremio, nuvio })), metas), { metas, fuso: 'Asia/Tokyo', modo: 'juntos', quem: 'Rui' });
}

// Um link feito para bloquear a página (milhões de episódios) é recusado depressa.
{
  const datas = Array.from({ length: 200001 }, () => AGORA);
  const link = criarPartilha({ vistos: [], series: [{ id: 'tt0903747', nome: 'X', episodios: 200001, quando: AGORA, leituras: [{ episodios: 200001, quando: AGORA, datas }] }] }, { agora: AGORA });
  let recusou = false;
  try { lerPartilha(link); } catch { recusou = true; }
  certo('recusa números absurdos', recusou);
}

// 3. Vazio, só séries, e o tamanho do link de históricos grandes.
{
  const vazio = lerPartilha(criarPartilha({ vistos: [], series: [] }, { agora: AGORA }));
  certo('sem nada visto', vazio.lido.vistos.length === 0 && vazio.lido.series.length === 0);
  const soSeries = { vistos: [], series: (await lerDemo()).series };
  const metas = metasDe(soSeries.series);
  idaEVolta('só séries', minutosDasSeries(soSeries, metas), { metas, fuso: 'Europe/Lisbon' });

  let semente = 11;
  const acaso = (n) => { semente = (semente * 48271) % 2147483647; return semente % n; };
  for (const n of [250, 1000, 3000]) {
    const itens = Array.from({ length: n }, (_, i) => ({ _id: `tt${String(1 + ((i * 4999 + acaso(4000)) % 16000000)).padStart(7, '0')}`, name: `F${i}`, type: 'movie', _ctime: '2021-01-01T00:00:00Z', state: { timesWatched: 1 + (acaso(6) === 0), lastWatched: new Date(AGORA - (i * 13 + acaso(12)) * 3600000).toISOString(), duration: 6e6, overallTimeWatched: 6e6 } }));
    const lido = { ...lerBiblioteca(itens), series: [] };
    const link = idaEVolta(`${n} filmes`, lido, { metas: metasDe(lido.vistos), fuso: 'Europe/Lisbon' });
    if (n === 250) certo('250 filmes cabem numa mensagem do Discord', link.length + 27 <= LINK_COMPRIDO, String(link.length));
  }
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
