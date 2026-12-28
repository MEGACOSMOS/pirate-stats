// Confirma a tradução do histórico do Nuvio para o formato do Stremio
// (bun scripts/testar-nuvio.mjs): datas nos três formatos, episódios e
// séries fora dos filmes, filmes a meio, o limiar dos 90 %, as contas que se
// seguem, os episódios das séries, o Stremio e o Nuvio juntos e a renovação da
// sessão. (O que o servidor faz com a da extensão está em testar-extensao.mjs.)
import { bibliotecaDoNuvio, seriesDoNuvio, emCursoDoNuvio, instanteNuvio, comSessao } from '../public/nuvio.js';
import { lerBiblioteca, lerSeries, lerSeriesComDatas, lerEmCurso, seriesAMeio, episodiosEm, juntarContas, resumoBase } from '../public/estatisticas.js';

let falhas = 0;
const confere = (nome, obtido, esperado) => {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? 'ok   ' : 'FALHA'} ${nome}${ok ? '' : ` — deu ${JSON.stringify(obtido)}, devia dar ${JSON.stringify(esperado)}`}`);
};

const ms = Date.UTC(2026, 2, 15, 21, 30, 0);
confere('data em milissegundos', instanteNuvio(ms), ms);
confere('data compacta (aaaammddhhmmss, UTC)', instanteNuvio(20260315213000), ms);
confere('data em segundos', instanteNuvio(ms / 1000), ms);
confere('sem data', [instanteNuvio(0), instanteNuvio(null), instanteNuvio('x')], [null, null, null]);

const H = 3600 * 1000;
const dia = (d, h = 21) => Date.UTC(2026, 0, d, h);
const vistos = [
  { content_id: 'tt0111161', content_type: 'movie', title: 'The Shawshank Redemption', season: null, episode: null, watched_at: dia(3) },
  // O mesmo filme visto outra vez: fica a data mais recente.
  { content_id: 'tt0111161', content_type: 'movie', title: 'The Shawshank Redemption', season: null, episode: null, watched_at: dia(20) },
  { content_id: 'tt0068646', content_type: 'film', title: '', season: null, episode: null, watched_at: 20260110220000 },
  // Episódios e séries não contam como filmes.
  { content_id: 'tt0903747', content_type: 'series', title: 'Breaking Bad', season: 1, episode: 1, watched_at: dia(5) },
  { content_id: 'tt0903747', content_type: 'series', title: 'Breaking Bad', season: null, episode: null, watched_at: dia(6) },
];
const progresso = [
  { content_id: 'tt0111161', content_type: 'movie', video_id: 'tt0111161', season: null, episode: null, position: 8500000, duration: 8520000, last_watched: dia(20) },
  // A meio (40 %).
  { content_id: 'tt0133093', content_type: 'movie', video_id: 'tt0133093', season: null, episode: null, position: 0.4 * 2 * H, duration: 2 * H, last_watched: dia(25) },
  // Acima dos 90 % mas desmarcado: nem visto nem a meio.
  { content_id: 'tt0109830', content_type: 'movie', video_id: 'tt0109830', season: null, episode: null, position: 0.95 * 2 * H, duration: 2 * H, last_watched: dia(26) },
  // Um episódio a meio não conta como visto, mas a série fica por acabar.
  { content_id: 'tt0903747', content_type: 'series', video_id: 'tt0903747:1:2', season: 1, episode: 2, position: 600000, duration: 2800000, last_watched: dia(27) },
];
const biblioteca = [
  { content_id: 'tt0068646', content_type: 'movie', name: 'The Godfather', poster: 'https://exemplo/godfather.jpg', added_at: dia(1) },
];

const itens = bibliotecaDoNuvio({ vistos, progresso, biblioteca });
confere('filmes traduzidos', itens.map((i) => i._id).sort(), ['tt0068646', 'tt0111161', 'tt0133093']);

const { vistos: lidos, porAcabar } = lerBiblioteca(itens);
const porId = Object.fromEntries(lidos.map((f) => [f._id || f.id, f]));
confere('vistos', lidos.map((f) => f.id), ['tt0111161', 'tt0068646']);
confere('data do revisto é a última', porId.tt0111161.quando, dia(20));
confere('data compacta lida', porId.tt0068646.quando, Date.UTC(2026, 0, 10, 22));
confere('nome e capa da biblioteca', [porId.tt0068646.nome, porId.tt0068646.poster], ['The Godfather', 'https://exemplo/godfather.jpg']);
confere('duração vem do progresso', porId.tt0111161.duracao, 8520000);
confere('cada filme conta uma vez', lidos.map((f) => f.vezes), [1, 1]);
confere('sem tempo a dar', lidos.map((f) => f.tempoReal), [0, 0]);
confere('não se sabe se foi a dar ou marcado', lidos.map((f) => f.reproduzido), [null, null]);
confere('a meio', porAcabar.map((f) => [f.id, Math.round(f.progresso * 100)]), [['tt0133093', 40]]);

const r = resumoBase(lidos, { fuso: 'UTC', agora: Date.UTC(2026, 5, 1) });
confere('resumo', [r.total, r.revistos, r.esteAno, r.desde], [2, 0, 2, dia(1)]);

// Vistos todos de uma vez (por exemplo, importados de outra aplicação): sem data certa.
const lote = Array.from({ length: 4 }, (_, i) => ({
  content_id: `tt100000${i}`, content_type: 'movie', title: `Filme ${i}`, season: null, episode: null, watched_at: dia(8) + i * 1000,
}));
const doLote = lerBiblioteca(bibliotecaDoNuvio({ vistos: lote })).vistos;
confere('lote importado fica sem data', doLote.map((f) => f.quando), [null, null, null, null]);

// Dos catálogos do TMDB vem o id dele; o do IMDb está no vídeo que esteve a dar.
const tmdb = {
  vistos: [
    { content_id: 'tmdb:603', content_type: 'movie', title: 'The Matrix', season: null, episode: null, watched_at: dia(16) },
    { content_id: 'tmdb:13', content_type: 'movie', title: 'Forrest Gump', season: null, episode: null, watched_at: dia(17) }, // nunca esteve a dar: fica com o id que tem
    { content_id: 'tt0133093', content_type: 'movie', title: 'The Matrix', season: null, episode: null, watched_at: dia(18) },
    { content_id: 'tmdb:1396', content_type: 'series', title: 'Breaking Bad', season: 1, episode: 1, watched_at: dia(19) },
    { content_id: 'tmdb:1396', content_type: 'series', title: 'Breaking Bad', season: 1, episode: 2, watched_at: dia(20) },
    { content_id: 'tt0903747', content_type: 'series', title: 'Breaking Bad', season: 1, episode: 2, watched_at: dia(21) },
  ],
  progresso: [
    { content_id: 'tmdb:603', content_type: 'movie', video_id: 'tt0133093', season: null, episode: null, position: 0, duration: 2 * H, last_watched: dia(16) },
    { content_id: 'tmdb:1396', content_type: 'series', video_id: 'tt0903747:1:2', season: 1, episode: 2, position: 0, duration: 2800000, last_watched: dia(20) },
  ],
};
const doTmdb = lerBiblioteca(bibliotecaDoNuvio(tmdb)).vistos;
confere('TMDB: o mesmo filme com dois ids conta uma vez', doTmdb.map((f) => [f.id, f.idApp, f.quando]), [['tt0133093', undefined, dia(18)], ['tmdb:13', undefined, dia(17)]]);
confere('TMDB: guarda o id do catálogo, para abrir na aplicação', lerBiblioteca(bibliotecaDoNuvio({ ...tmdb, vistos: tmdb.vistos.slice(0, 1) })).vistos.map((f) => [f.id, f.idApp]), [['tt0133093', 'tmdb:603']]);
confere('TMDB: os episódios da mesma série juntam-se', lerSeriesComDatas(seriesDoNuvio(tmdb)).map((s) => [s.id, s.idApp, s.episodios, s.duracao]), [['tt0903747', 'tmdb:1396', 2, 2800000]]);

// ——— As duas contas juntas: um filme que está nas duas conta uma vez ———
const doStremio = (id, nome, estado) => ({
  _id: id, type: 'movie', name: nome, _ctime: new Date(dia(1)).toISOString(), removed: false, temp: false,
  state: { timesWatched: 0, lastWatched: null, duration: 0, overallTimeWatched: 0, timeOffset: 0, ...estado },
});
const noStremio = lerBiblioteca([
  // Visto duas vezes no Stremio (pelo tempo a dar); no Nuvio, visto mais tarde.
  doStremio('tt0111161', 'The Shawshank Redemption', { timesWatched: 1, lastWatched: new Date(dia(10)).toISOString(), duration: 8520000, overallTimeWatched: 2 * 8520000 }),
  // Visto no Stremio; no Nuvio ficou a meio.
  doStremio('tt0133093', 'The Matrix', { timesWatched: 1, lastWatched: new Date(dia(12)).toISOString(), duration: 2 * H, overallTimeWatched: 2 * H }),
  // Só no Stremio: um visto e um a meio.
  doStremio('tt0120737', 'The Lord of the Rings', { timesWatched: 1, lastWatched: new Date(dia(14)).toISOString(), duration: 3 * H, overallTimeWatched: 3 * H }),
  doStremio('tt0080684', 'The Empire Strikes Back', { duration: 2 * H, timeOffset: H, lastWatched: new Date(dia(15)).toISOString() }),
  // Um dos filmes importados em lote para o Nuvio, visto a sério no Stremio.
  doStremio('tt1000001', 'Filme 1', { timesWatched: 1, lastWatched: new Date(dia(9)).toISOString(), duration: 2 * H, overallTimeWatched: 2 * H }),
]);
const noNuvio = lerBiblioteca(bibliotecaDoNuvio({ vistos: [...vistos, ...lote], progresso, biblioteca }));
const juntos = juntarContas({ stremio: noStremio, nuvio: noNuvio });
const j = Object.fromEntries(juntos.vistos.map((f) => [f.id, f]));
confere('juntos: cada filme uma vez', juntos.vistos.map((f) => f.id).sort(),
  ['tt0068646', 'tt0111161', 'tt0120737', 'tt0133093', 'tt1000000', 'tt1000001', 'tt1000002', 'tt1000003']);
confere('juntos: onde está cada um', [j.tt0111161.em, j.tt0068646.em, j.tt0120737.em], [['stremio', 'nuvio'], ['nuvio'], ['stremio']]);
confere('juntos: as vezes não se somam', j.tt0111161.vezes, 2);
confere('juntos: a data mais recente', j.tt0111161.quando, dia(20));
confere('juntos: o tempo a dar é o do Stremio', j.tt0111161.tempoReal, 2 * 8520000);
confere('juntos: a data certa ganha à do lote', [j.tt1000001.quando, j.tt1000000.quando], [dia(9), null]);
confere('juntos: visto numa conta não fica a meio', juntos.porAcabar.map((f) => [f.id, f.em]), [['tt0080684', ['stremio']]]);
confere('juntos: nome do filme e não o id', j.tt0133093.nome, 'The Matrix');
// Ao clicar, cada filme abre na app onde foi visto mais recentemente.
confere('juntos: abre na app da vez mais recente', [j.tt0111161.app, j.tt0068646.app, j.tt0120737.app], ['nuvio', 'nuvio', 'stremio']);
confere('juntos: um filme a meio abre na sua app', juntos.porAcabar.map((f) => f.app), ['stremio']);
const importado = juntarContas({
  stremio: { vistos: [{ id: 'tt1', nome: 'A', vezes: 1, quando: dia(5), duracao: 0, tempoReal: 0 }] },
  nuvio: { vistos: [{ id: 'tt1', nome: 'A', vezes: 1, quando: null, dataStremio: dia(30), duracao: 0, tempoReal: 0 }] },
});
confere('juntos: importado mais tarde noutra app, abre onde foi visto', importado.vistos[0].app, 'stremio');
confere('juntos: ordem pela data', juntos.vistos.slice(0, 4).map((f) => f.id), ['tt0111161', 'tt0120737', 'tt0133093', 'tt0068646']);

// ——— Séries: no Nuvio cada episódio tem a sua data ———
const episodio = (id, season, episode, watched_at, title = 'Breaking Bad') => ({ content_id: id, content_type: 'series', title, season, episode, watched_at });
const seriesNuvio = lerSeriesComDatas(seriesDoNuvio({
  vistos: [
    ...vistos, // S1E1 em janeiro de 2026 e a própria série, que não é um episódio
    episodio('tt0903747', 1, 1, dia(28)), // o mesmo episódio outra vez: conta um, na última data
    episodio('tt0903747', 1, 2, Date.UTC(2025, 11, 30, 21)),
    episodio('tt0903747', 1, 3, null), // sem data
    // Uma temporada marcada de uma vez: conta, mas sem datas.
    ...[1, 2, 3, 4].map((n) => episodio('tt7366338', 1, n, dia(9) + n * 1000, 'Chernobyl')),
  ],
  progresso,
  biblioteca: [{ content_id: 'tt7366338', content_type: 'series', name: 'Chernobyl (2019)', poster: 'https://exemplo/chernobyl.jpg', added_at: dia(2) }],
}));
const bb = seriesNuvio.find((s) => s.id === 'tt0903747');
const ch = seriesNuvio.find((s) => s.id === 'tt7366338');
confere('séries: episódios diferentes', seriesNuvio.map((s) => [s.nome, s.episodios]), [['Chernobyl (2019)', 4], ['Breaking Bad', 3]]);
confere('séries: a data é a do último episódio', bb.quando, dia(28));
confere('séries: cada episódio no seu ano', [episodiosEm(bb, 2026), episodiosEm(bb, 2025)], [1, 1]);
confere('séries: temporada marcada de uma vez fica sem data', [ch.quando, episodiosEm(ch, 2026)], [null, 0]);
confere('séries: duração do episódio e capa', [bb.duracao, ch.poster], [2800000, 'https://exemplo/chernobyl.jpg']);

// ——— Séries: no Stremio, os episódios vêm em bits e há uma só data ———
const serie = (id, name, estado, type = 'series') => ({ ...doStremio(id, name, estado), type });
const s = 12345; // as datas do leitor têm segundos e milésimos (as horas certas são de estreias)
const seriesStremio = await lerSeries([
  // O exemplo dos testes do próprio Stremio: 5 episódios vistos.
  serie('tt2934286', 'Halo', { timesWatched: 9, watched: 'tt2934286:1:5:5:eJyTZwAAAEAAIA==', lastWatched: new Date(dia(11) + s).toISOString() }),
  serie('tt0903747', 'Breaking Bad', { timesWatched: 2, lastWatched: new Date(dia(3) + s).toISOString() }), // registo antigo: vale o contador
  serie('kitsu:1', 'Cowboy Bebop', { timesWatched: 4, watched: 'estragado', lastWatched: '' }, 'anime'),
  serie('tt0944947', 'Game of Thrones', { timesWatched: 0, watched: null }), // só na biblioteca
  doStremio('tt0133093', 'The Matrix', { timesWatched: 1 }),
]);
confere('séries do Stremio: episódios', seriesStremio.map((s) => [s.nome, s.episodios]), [['Halo', 5], ['Cowboy Bebop', 4], ['Breaking Bad', 2]]);
confere('séries do Stremio: contam no ano da última vez', [episodiosEm(seriesStremio[0], 2026), episodiosEm(seriesStremio[0], 2025), episodiosEm(seriesStremio[1], 2026)], [5, 0, 0]);
confere('séries do Stremio: vezes, pelos episódios vistos outra vez', seriesStremio.map((x) => x.vezes), [2, 1, 1]);
confere('sem biblioteca não há séries', await lerSeries(null), []);

const seriesJuntas = juntarContas({ stremio: { ...noStremio, series: seriesStremio }, nuvio: { ...noNuvio, series: seriesNuvio } }).series;
const bbJunta = seriesJuntas.find((s) => s.id === 'tt0903747');
confere('séries juntas: uma vez, sem somar episódios', [seriesJuntas.length, bbJunta.episodios, bbJunta.em, bbJunta.app], [4, 3, ['stremio', 'nuvio'], 'nuvio']);
confere('séries juntas: o ano com mais episódios das duas contas', [episodiosEm(bbJunta, 2026), episodiosEm(bbJunta, 2025)], [2, 1]);

// ——— Séries por acabar: no Nuvio, o episódio que ficou a meio ou o seguinte ao último visto ———
const umPorDia = (n) => Array.from({ length: n }, (_, i) => 14000 + i); // já estrearam todos
const sabidas = {
  tt0903747: { n: 'Breaking Bad', s: [[1, 7], [2, 13]], e: umPorDia(20) },
  tt7366338: { n: 'Chernobyl', s: [[1, 5]], e: umPorDia(5) },
};
const agoraSeries = Date.UTC(2026, 11, 28);
const meioDe = (emCurso) => seriesAMeio(emCurso, sabidas, agoraSeries).map((x) => [x.nome, x.temporada, x.episodio, x.faltam, Math.round(x.progresso * 1000) / 1000]);
const doNuvio = (historico) => meioDe(emCursoDoNuvio(historico));
const aDar = (season, episode, position, last_watched, mais) => ({ content_id: 'tt0903747', content_type: 'series', video_id: `tt0903747:${season}:${episode}`, season, episode, position, duration: 2800000, last_watched, ...mais });

confere('a meio: o episódio que ficou a meio', doNuvio({ vistos, progresso, biblioteca }), [['Breaking Bad', 1, 2, 19, 0.061]]);
confere('a meio: a data é a de quando se viu', emCursoDoNuvio({ vistos, progresso }).map((x) => [x.id, x.quando]), [['tt0903747', dia(27)]]);
confere('a meio: sem nenhum a meio, o seguinte ao último visto', doNuvio({ vistos }), [['Breaking Bad', 1, 2, 19, 0.05]]);
confere('a meio: do fim de uma temporada para a outra', doNuvio({ vistos: [1, 2, 3, 4, 5, 6, 7].map((n) => episodio('tt0903747', 1, n, dia(n))) }), [['Breaking Bad', 2, 1, 13, 0.35]]);
confere('a meio: só começada, sem episódios vistos', doNuvio({ progresso: [aDar(1, 1, 1400000, dia(3))] }), [['Breaking Bad', 1, 1, 20, 0.025]]);
confere('a meio: um episódio nos 95 % já não está a meio', doNuvio({ progresso: [aDar(1, 1, 2660000, dia(3))] }), []);
confere('a meio: a sobra de um episódio antigo não conta', doNuvio({ vistos: [episodio('tt0903747', 1, 4, dia(9))], progresso: [aDar(1, 2, 900000, dia(2))] }), [['Breaking Bad', 1, 5, 16, 0.2]]);
confere('a meio: um episódio já visto que se parou a meio de rever', doNuvio({ vistos: [episodio('tt0903747', 1, 1, dia(9)), episodio('tt0903747', 1, 2, dia(10))], progresso: [aDar(1, 1, 900000, dia(12))] }), [['Breaking Bad', 1, 3, 18, 0.1]]);
confere('a meio: vista toda, acabou', doNuvio({ vistos: [1, 2, 3, 4, 5].map((n) => episodio('tt7366338', 1, n, dia(n), 'Chernobyl')) }), []);
confere('a meio: do TMDB, junta-se e abre pelo id do catálogo', emCursoDoNuvio(tmdb).map((x) => [x.id, x.idApp, x.ultimo]), [['tt0903747', 'tmdb:1396', { t: 1, e: 2 }]]);
confere('a meio: os filmes não entram', emCursoDoNuvio({ vistos: vistos.slice(0, 3), progresso: progresso.slice(0, 3) }), []);
confere('a meio: sem histórico', emCursoDoNuvio(), []);

// Nas duas contas: vai-se onde se viu mais recentemente, e um episódio visto numa está visto.
const noStremioEm = (video, timeOffset, ultimo, quando) => serie('tt0903747', 'Breaking Bad', {
  timesWatched: 1, duration: 2800000, timeOffset, video_id: `tt0903747:${video}`, lastWatched: new Date(quando).toISOString(), overallTimeWatched: 2800000,
  watched: ultimo && `tt0903747:${ultimo}:5:eJyTZwAAAEAAIA==`,
});
const nasDuasContas = async (stremio, nuvio) => {
  const { emCurso } = juntarContas({ stremio: { ...noStremio, emCurso: await lerEmCurso([stremio]) }, nuvio: { ...noNuvio, emCurso: emCursoDoNuvio(nuvio) } });
  return [...meioDe(emCurso)[0] || [], emCurso[0].em.join('+'), emCurso[0].app];
};
confere('a meio nas duas: a do Stremio é a mais recente', await nasDuasContas(noStremioEm('1:4', 1400000, '1:3', dia(20)), { vistos: [episodio('tt0903747', 1, 1, dia(2))] }),
  ['Breaking Bad', 1, 4, 17, 0.175, 'stremio+nuvio', 'stremio']);
confere('a meio nas duas: a do Nuvio é a mais recente', await nasDuasContas(noStremioEm('1:4', 1400000, '1:3', dia(20)), { vistos: [episodio('tt0903747', 1, 5, dia(25))] }),
  ['Breaking Bad', 1, 6, 15, 0.25, 'stremio+nuvio', 'nuvio']);
confere('a meio nas duas: o que estava à espera já foi visto na outra', await nasDuasContas(noStremioEm('1:4', 1, '1:3', dia(20)), { vistos: [episodio('tt0903747', 1, 4, dia(10)), episodio('tt0903747', 1, 5, dia(11))] }),
  ['Breaking Bad', 1, 6, 15, 0.25, 'stremio+nuvio', 'stremio']);
confere('a meio nas duas: tirada do Stremio, mas vista depois no Nuvio', await nasDuasContas(noStremioEm('1:4', 0, '1:3', dia(20)), { vistos: [episodio('tt0903747', 1, 4, dia(25))] }),
  ['Breaking Bad', 1, 5, 16, 0.2, 'stremio+nuvio', 'nuvio']);

// ——— A sessão ———

// O servidor do Nuvio, com a resposta que se quiser à renovação.
let renovar;
let renovacoes = 0;
globalThis.fetch = async (url) => {
  const [estado, corpo] = String(url).includes('/auth/v1/token') ? (renovacoes++, renovar()) : [404, {}];
  return new Response(JSON.stringify(corpo), { status: estado });
};
const nova = () => [200, { access_token: 'nova', refresh_token: 'r2', expires_in: 7200 }];
const sessaoCom = (expira) => ({ acesso: 'velha', renovar: 'r1', expira, perfil: 3 });
const tentar = async (sessao, fazer) => {
  renovacoes = 0;
  let guardadas = 0;
  try {
    const r = await Promise.all([1, 2, 3].map(() => comSessao(sessao, () => { guardadas++; }, fazer)));
    return [r.join('+'), renovacoes, guardadas];
  } catch (e) { return [e.sessaoAcabou ? 'acabou' : `erro ${e.estado ?? 'de rede'}`, sessao.renovar, guardadas]; }
};
const emDuasHoras = () => Date.now() + 2 * H;
renovar = nova;
confere('sessão: a chave ainda serve', await tentar(sessaoCom(emDuasHoras()), async (a) => a), ['velha+velha+velha', 0, 0]);
const quase = sessaoCom(Date.now() + 30000);
confere('sessão: a acabar, renova-se uma vez para todos os pedidos', await tentar(quase, async (a) => a), ['nova+nova+nova', 1, 1]);
confere('sessão: fica com as chaves novas e com o resto', [quase.acesso, quase.renovar, quase.expira > Date.now() + H, quase.perfil], ['nova', 'r2', true, 3]);
const soNova = async (a) => { if (a !== 'nova') throw Object.assign(new Error('JWT expired'), { estado: 401 }); return a; };
confere('sessão: recusada antes do tempo, renova-se e repete', await tentar(sessaoCom(emDuasHoras()), soNova), ['nova+nova+nova', 1, 1]);
for (const [nome, estado, corpo, esperado] of [
  ['a chave já não existe', 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 'acabou'],
  ['conta suspensa', 403, { code: 403, error_code: 'user_banned', msg: 'User is banned' }, 'acabou'],
  ['recusada na forma do OAuth', 400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' }, 'acabou'],
  ['pedidos a mais', 429, { code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }, 'erro 429'],
  ['o Nuvio em baixo', 503, {}, 'erro 503'],
  ['a chave pública recusada', 401, { message: 'Invalid authentication credentials' }, 'erro 401'],
]) {
  renovar = () => [estado, corpo];
  confere(`sessão: ${nome}`, await tentar(sessaoCom(0), async (a) => a), [esperado, 'r1', 0]);
}
renovar = () => { throw new TypeError('fetch failed'); };
confere('sessão: sem Internet', await tentar(sessaoCom(0), async (a) => a), ['erro de rede', 'r1', 0]);

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
