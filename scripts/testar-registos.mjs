// Simula o que o Stremio grava quando alguém vê, revê, interrompe, marca e
// desmarca filmes e séries, e confirma que o painel lê bem cada caso.
// As regras do simulador são as do stremio-core (src/models/player.rs e
// src/types/library/library_item.rs), ramo development, outubro de 2026.
// Correr com: bun scripts/testar-registos.mjs
import { deflateSync } from 'node:zlib';
import { lerBiblioteca, lerSeries, lerEmCurso, seriesAMeio, acertarVezes, acertarEpisodios } from '../public/estatisticas.js';

const MIN = 60000;
const DUR = 120 * MIN; // filme de 2 h

class Filme {
  duracao = DUR;
  constructor(id, { naBiblioteca = true } = {}) {
    this.video = id;
    this.item = {
      _id: id, name: id, type: 'movie', removed: !naBiblioteca, temp: !naBiblioteca,
      _ctime: '2026-01-01T00:00:00Z',
      state: { lastWatched: null, timeWatched: 0, timeOffset: 0, overallTimeWatched: 0, timesWatched: 0, flaggedWatched: 0, duration: 0, video_id: null },
    };
  }

  // Player: Action::TimeChanged (player.rs ~640-740), um passo de cada vez.
  tempo(agora, t) {
    const s = this.item.state;
    s.lastWatched = new Date(agora).toISOString();
    if (s.video_id !== this.video) {
      s.video_id = this.video;
      s.overallTimeWatched += s.timeWatched;
      s.timeWatched = 0;
      s.flaggedWatched = 0;
    } else {
      const d = Math.max(0, t - s.timeOffset);
      s.timeWatched += d;
      s.overallTimeWatched += d;
    }
    if (t > s.timeOffset) { s.timeOffset = t; s.duration = this.duracao; }
    if (s.flaggedWatched === 0 && s.duration > 0 && s.timeWatched > s.duration * 0.7) {
      s.flaggedWatched = 1;
      s.timesWatched += 1;
      this.aoPassarDos70?.();
    }
    if (this.item.temp && s.timesWatched === 0) this.item.removed = true;
    if (this.item.removed) this.item.temp = true;
  }

  // Player: Action::Seek — mexe no ponto e na data, não no tempo visto.
  saltar(agora, t) {
    this.item.state.lastWatched = new Date(agora).toISOString();
    this.item.state.timeOffset = t;
  }

  // Fechar o leitor: depois dos créditos (90 %) o ponto volta a 0 (player.rs ~1300).
  fechar() {
    const s = this.item.state;
    if (s.timeOffset > s.duration * 0.9) s.timeOffset = 0;
  }

  // Ver do ponto atual até `ate` (fração), com atualizações a cada 10 s, como a app.
  ver(inicio, ate, { de = null } = {}) {
    let agora = Date.parse(inicio);
    if (de !== null) this.saltar(agora, de * this.duracao);
    let t = this.item.state.timeOffset;
    this.tempo(agora, t);
    while (t < ate * this.duracao) {
      t = Math.min(ate * this.duracao, t + 10000);
      agora += 10000;
      this.tempo(agora, t);
    }
    this.fechar();
    return this;
  }

  // library_item.rs: mark_as_watched(true/false)
  marcar(agora) {
    const s = this.item.state;
    s.timesWatched += 1;
    s.lastWatched = new Date(agora).toISOString();
    s.timeOffset = 0;
    return this;
  }
  desmarcar() { this.item.state.timesWatched = 0; return this; }
  tirarDaBiblioteca() { this.item.removed = true; this.item.temp = false; return this; }
}

// Uma série: um bit por episódio em state.watched, e o vídeo muda de episódio para episódio.
class Serie extends Filme {
  duracao = 50 * MIN;
  bits = new Uint8Array(4); // até 32 episódios
  // estreados: quantos episódios já estrearam (sem ele, nunca há seguinte).
  constructor(id, { estreados = 0, ...opcoes } = {}) {
    super(id, opcoes);
    this.estreados = estreados;
    this.item.type = 'series';
    this.item.state.lastWatched = this.item._ctime.replace('00Z', '07.345Z'); // a de quando foi para a biblioteca
  }
  // O campo começa pelo mais adiantado dos episódios vistos (stremio-watched-bitfield).
  visto(n) { return !!(this.bits[(n - 1) >> 3] & (1 << ((n - 1) % 8))); }
  marcarBit(n) {
    this.bits[(n - 1) >> 3] |= 1 << ((n - 1) % 8);
    let ultimo = this.bits.length * 8;
    while (!this.visto(ultimo)) ultimo -= 1;
    this.item.state.watched = `${this.item._id}:1:${ultimo}:${ultimo}:${deflateSync(this.bits).toString('base64')}`;
  }
  // library_item.rs, advance_to_video: a série passa a estar no episódio n.
  avancar(n) {
    Object.assign(this.item.state, {
      video_id: `${this.item._id}:1:${n}`, overallTimeWatched: this.item.state.overallTimeWatched + this.item.state.timeWatched,
      timeWatched: 0, flaggedWatched: 0, timeOffset: 1,
    });
  }
  // player.rs, item_state_update: depois dos créditos, passa ao seguinte, se já estreou.
  fechar() {
    const s = this.item.state;
    if (s.timeOffset <= s.duration * 0.9) return;
    s.timeOffset = 0;
    const n = Number(this.video.split(':')[2]) + 1;
    if (n <= this.estreados) this.avancar(n);
  }
  // library_item.rs, reconcile_series_resume_after_watched_change: marcar a temporada passa ao
  // primeiro por ver, ou tira a série de "Continuar a ver" se não houver nenhum.
  marcarTemporada(ate, estreia) {
    this.marcarEpisodios(1, ate, estreia);
    const s = this.item.state;
    if (!s.video_id) return this;
    let n = Number(s.video_id.split(':')[2]);
    if (!this.visto(n)) return this;
    while (n <= this.estreados && this.visto(n)) n += 1;
    if (n <= this.estreados) this.avancar(n);
    else s.timeOffset = 0;
    return this;
  }
  // ActionLibrary::RewindLibraryItem: tirar de "Continuar a ver".
  dispensar() { this.item.state.timeOffset = 0; return this; }
  aoPassarDos70() { this.marcarBit(Number(this.video.split(':')[2])); }
  verEpisodio(n, inicio, ate = 0.97) {
    this.video = `${this.item._id}:1:${n}`;
    this.item.state.timeOffset = 0;
    return this.ver(inicio, ate, { de: 0 });
  }
  // Marcar episódios (ou uma temporada) à mão: só os bits; a data passa a ser a de
  // estreia, se for mais recente do que a que lá está (library_item.rs, mark_video_as_watched).
  marcarEpisodios(de, ate, estreia) {
    for (let n = de; n <= ate; n++) this.marcarBit(n);
    if (Date.parse(estreia) > Date.parse(this.item.state.lastWatched)) this.item.state.lastWatched = new Date(estreia).toISOString();
    return this;
  }
}

let falhas = 0;
function verifica(nome, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${ok ? '' : `\n      obtido:   ${JSON.stringify(obtido)}\n      esperado: ${JSON.stringify(esperado)}`}`);
}
// Como o painel vê um filme: visto? quantas vezes? com que data? ficou a meio?
function leitura(filme) {
  const { vistos, porAcabar } = lerBiblioteca([filme.item]);
  const v = vistos[0];
  return v
    ? { visto: true, vezes: v.vezes, data: v.quando && new Date(v.quando).toISOString().slice(0, 16) }
    : { visto: false, aMeio: porAcabar.length === 1 };
}

// 1. Ver um filme até ao fim (os créditos contam): 1 vez, data = quando acabou.
verifica('visto até ao fim',
  leitura(new Filme('a').ver('2026-03-10T20:00:00Z', 0.97)),
  { visto: true, vezes: 1, data: '2026-03-10T21:56' });

// 2. Parar nos 60 %: não conta como visto, fica a meio.
verifica('parado nos 60 %', leitura(new Filme('a').ver('2026-03-10T20:00:00Z', 0.6)), { visto: false, aMeio: true });

// 3. Parar nos 75 %: o Stremio já o dá como visto (70 %).
verifica('parado nos 75 %', leitura(new Filme('a').ver('2026-03-10T20:00:00Z', 0.75)), { visto: true, vezes: 1, data: '2026-03-10T21:30' });

// 4. Ver em duas noites (50 % + 50 %): 1 vez, data da segunda noite.
verifica('visto em duas noites',
  leitura(new Filme('a').ver('2026-03-10T21:00:00Z', 0.5).ver('2026-03-11T21:00:00Z', 0.97)),
  { visto: true, vezes: 1, data: '2026-03-11T21:56' });

// 5. Rever do início um ano depois: o Stremio não soma, mas o painel deve contar 2.
verifica('revisto um ano depois',
  leitura(new Filme('a').ver('2025-03-10T20:00:00Z', 0.97).ver('2026-03-10T20:00:00Z', 0.97, { de: 0 })),
  { visto: true, vezes: 2, data: '2026-03-10T21:56' });

// 6. Visto três vezes.
verifica('visto três vezes',
  leitura(new Filme('a').ver('2024-01-01T20:00:00Z', 0.97).ver('2025-01-01T20:00:00Z', 0.97, { de: 0 }).ver('2026-01-01T20:00:00Z', 0.97, { de: 0 })),
  { visto: true, vezes: 3, data: '2026-01-01T21:56' });

// 7. Visto e depois só uma cena (~10 min): continua 1 vez; a data passa a ser a da cena.
verifica('visto + uma cena depois',
  leitura(new Filme('a').ver('2026-02-01T20:00:00Z', 0.97).ver('2026-05-01T20:00:00Z', 0.5, { de: 0.42 })),
  { visto: true, vezes: 1, data: '2026-05-01T20:09' });

// 8. Visto e depois revisto até metade: 1 vez (meia revisão não conta).
verifica('visto + meia revisão',
  leitura(new Filme('a').ver('2026-02-01T20:00:00Z', 0.97).ver('2026-05-01T20:00:00Z', 0.5, { de: 0 })),
  { visto: true, vezes: 1, data: '2026-05-01T21:00' });

// 9. Saltar para o fim sem ver: não conta como visto.
verifica('saltou para o fim sem ver',
  leitura(new Filme('a').ver('2026-03-10T20:00:00Z', 0.05).ver('2026-03-10T20:10:00Z', 0.97, { de: 0.95 })),
  { visto: false, aMeio: false });

// 10. Marcado como visto à mão, sem o ver: 1 vez, data = quando marcou.
verifica('marcado à mão',
  leitura(new Filme('a').marcar('2026-04-02T10:00:00Z')),
  { visto: true, vezes: 1, data: '2026-04-02T10:00' });

// 11. Visto e depois DESmarcado: já não é visto (era o erro).
verifica('visto e depois desmarcado',
  leitura(new Filme('a').ver('2026-03-10T20:00:00Z', 0.97).desmarcar()),
  { visto: false, aMeio: false });

// 12. Desmarcado e marcado outra vez: 1 vez.
verifica('desmarcado e marcado de novo',
  leitura(new Filme('a').ver('2026-03-10T20:00:00Z', 0.97).desmarcar().marcar('2026-03-12T09:00:00Z')),
  { visto: true, vezes: 1, data: '2026-03-12T09:00' });

// 13. Visto sem estar na biblioteca (fica "temporário" no Stremio): conta.
verifica('visto fora da biblioteca',
  leitura(new Filme('a', { naBiblioteca: false }).ver('2026-03-10T20:00:00Z', 0.97)),
  { visto: true, vezes: 1, data: '2026-03-10T21:56' });

// 14. Visto e depois tirado da biblioteca: continua a contar.
verifica('visto e tirado da biblioteca',
  leitura(new Filme('a').ver('2026-03-10T20:00:00Z', 0.97).tirarDaBiblioteca()),
  { visto: true, vezes: 1, data: '2026-03-10T21:56' });

// 15. Começado fora da biblioteca e abandonado aos 20 %: fica a meio, não visto.
verifica('começado fora da biblioteca, abandonado',
  leitura(new Filme('a', { naBiblioteca: false }).ver('2026-03-10T20:00:00Z', 0.2)),
  { visto: false, aMeio: true });

// 16. Séries não entram.
const serie = new Filme('s').ver('2026-03-10T20:00:00Z', 0.97);
serie.item.type = 'series';
verifica('séries ficam de fora', lerBiblioteca([serie.item]).vistos.length, 0);

// 17. Visto uma vez, mas o stream deu ao leitor uma duração errada (40 min num
// filme de 2 h): pelo tempo a dar parecia visto 3 vezes. Com a duração do
// Cinemeta (120 min), volta a 1.
const streamCurto = new Filme('a').ver('2026-03-10T20:00:00Z', 0.97);
streamCurto.item.state.duration = DUR / 3;
const lidoCurto = lerBiblioteca([streamCurto.item]).vistos;
verifica('duração errada do stream engana', lidoCurto[0].vezes, 3);
verifica('a duração do Cinemeta corrige', acertarVezes(lidoCurto, { a: { m: 120 } })[0].vezes, 1);

// 18. Revisto a sério: a duração do Cinemeta não tira revisões.
const revistoTres = lerBiblioteca([new Filme('a').ver('2024-01-01T20:00:00Z', 0.97).ver('2025-01-01T20:00:00Z', 0.97, { de: 0 })
  .ver('2026-01-01T20:00:00Z', 0.97, { de: 0 }).item]).vistos;
verifica('revisto com o Cinemeta', acertarVezes(revistoTres, { a: { m: 120 } })[0].vezes, 3);

// 19. Sem contar revistos: cada filme visto conta uma vez (e volta, ao ligar outra vez).
verifica('a contar outra vez', acertarVezes(revistoTres, {})[0].vezes, 3);

// ——— Séries ———

const leituraSerie = async (serie, metas = {}) => {
  const [s] = acertarEpisodios(await lerSeries([serie.item]), metas);
  return s ? { episodios: s.episodios, vezes: s.vezes, data: s.quando && new Date(s.quando).toISOString().slice(0, 16), minutos: Math.round(s.tempoReal / MIN) } : null;
};
const dias = (...datas) => datas.map((d) => Math.floor(Date.parse(d) / 86400000));

// 20. Três episódios seguidos: 3 episódios, a data do último, e o tempo a dar dos
// três (o Stremio grava quase o dobro: soma outra vez o de cada episódio, ao mudar).
const tres = new Serie('tt0000001').verEpisodio(1, '2026-03-10T20:00:03.120Z').verEpisodio(2, '2026-03-11T20:00:05.480Z').verEpisodio(3, '2026-03-12T20:00:07.950Z');
verifica('três episódios', await leituraSerie(tres), { episodios: 3, vezes: 1, data: '2026-03-12T20:48', minutos: 146 });
verifica('o Stremio gravou a mais', Math.round(tres.item.state.overallTimeWatched / MIN), 243);

// 21. Um episódio só até meio: não conta.
verifica('um episódio até meio', await leituraSerie(new Serie('tt0000001').verEpisodio(1, '2026-03-10T20:00:03.120Z', 0.5)), null);

// 22. A série toda vista outra vez: os mesmos episódios, 2 vezes.
const duas = new Serie('tt0000001');
for (const mes of ['01', '06']) for (const n of [1, 2, 3, 4]) duas.verEpisodio(n, `2026-${mes}-1${n}T21:00:04.250Z`);
verifica('vista duas vezes', await leituraSerie(duas), { episodios: 4, vezes: 2, data: '2026-06-14T21:48', minutos: 388 });

// 23. Dois episódios vistos e o resto da temporada marcado: a data é a de quando se viu.
verifica('vistos dois e marcada a temporada',
  await leituraSerie(new Serie('tt0000001').verEpisodio(1, '2026-03-10T20:00:03.120Z').verEpisodio(2, '2026-03-11T20:00:05.480Z').marcarEpisodios(1, 8, '2020-05-08T00:00:00Z')),
  { episodios: 8, vezes: 1, data: '2026-03-11T20:48', minutos: 97 });

// 24. Marcar um episódio que estreou depois: a data gravada é a da estreia, não a de quando se viu.
verifica('marcado um episódio mais recente',
  await leituraSerie(new Serie('tt0000001').verEpisodio(1, '2026-03-10T20:00:03.120Z').marcarEpisodios(2, 2, '2026-04-02T01:00:00Z')),
  { episodios: 2, vezes: 1, data: null, minutos: 49 });

// 25. Uma temporada só marcada à mão: conta os episódios, sem data (a gravada é a de quando foi para a biblioteca).
verifica('temporada só marcada', await leituraSerie(new Serie('tt0000001').marcarEpisodios(1, 10, '2019-05-08T00:00:00Z')), { episodios: 10, vezes: 1, data: null, minutos: 0 });

// 26. A série inteira marcada na biblioteca: sem bits. Contam os episódios que já tinham estreado.
const estreias = { tt0000001: { e: dias('2024-01-01', '2024-01-08', '2024-01-15', '2026-05-01') } };
verifica('série inteira marcada', await leituraSerie(new Serie('tt0000001').marcar('2026-04-02T10:00:09.100Z'), estreias), { episodios: 3, vezes: 1, data: null, minutos: 0 });
verifica('série inteira marcada, sem Cinemeta', await leituraSerie(new Serie('tt0000001').marcar('2026-04-02T10:00:09.100Z')), { episodios: 1, vezes: 1, data: null, minutos: 0 });
verifica('e depois desmarcada', await leituraSerie(new Serie('tt0000001').marcar('2026-04-02T10:00:09.100Z').desmarcar(), estreias), null);

// 27. Visto um episódio e depois marcada a série inteira: não é o episódio visto duas vezes.
verifica('um episódio visto e a série marcada', (await leituraSerie(new Serie('tt0000001').verEpisodio(1, '2026-03-10T20:00:03.120Z').marcar('2026-04-02T10:00:09.100Z'), estreias)).vezes, 1);

// 28. A mesma série em dois catálogos (o do TMDB tem outro id): conta uma vez.
const doTmdb = new Serie('tmdb:1396').verEpisodio(1, '2026-03-10T20:00:03.120Z');
doTmdb.item.state.video_id = 'tt0000001:1:1';
const outra = new Serie('tt0000001').verEpisodio(1, '2026-01-10T20:00:03.120Z').verEpisodio(2, '2026-01-11T20:00:03.120Z');
verifica('a mesma série em dois catálogos',
  (await lerSeries([doTmdb.item, outra.item])).map((s) => [s.id, s.idApp, s.episodios, new Date(s.quando).toISOString().slice(0, 10)]),
  [['tt0000001', 'tmdb:1396', 2, '2026-03-10']]);

// 29. E o mesmo filme: o tempo a dar dos dois registos soma-se (foi visto duas vezes).
const noTmdb = new Filme('tmdb:603').ver('2026-03-10T20:00:00Z', 0.97);
noTmdb.item.behaviorHints = { defaultVideoId: 'tt0133093' };
verifica('o mesmo filme em dois catálogos',
  lerBiblioteca([noTmdb.item, new Filme('tt0133093').ver('2025-03-10T20:00:00Z', 0.97).item]).vistos.map((f) => [f.id, f.idApp, f.vezes, new Date(f.quando).toISOString().slice(0, 10)]),
  [['tt0133093', 'tmdb:603', 2, '2026-03-10']]);

// ——— Séries por acabar ———

// O que o Cinemeta diz de uma série com uma temporada de n episódios, um por semana desde 2024.
const deUmaTemporada = (n, dia1 = '2024-01-01') => ({ tt0000001: { n: 'Uma série', s: [[1, n]], e: Array.from({ length: n }, (_, i) => dias(dia1)[0] + 7 * i) } });
const AGORA = Date.parse('2026-12-28T12:00:00Z');
const aMeio = async (serie, metas = deUmaTemporada(8), agora = AGORA) =>
  seriesAMeio(await lerEmCurso([serie.item].flat()), metas, agora).map((s) => [s.temporada, s.episodio, s.faltam, Math.round(s.progresso * 1000) / 1000]);
const de8 = () => new Serie('tt0000001', { estreados: 8 });
const vistosAte = (n, serie = de8()) => {
  for (let i = 1; i <= n; i++) serie.verEpisodio(i, `2026-03-${String(9 + i).padStart(2, '0')}T20:00:03.120Z`);
  return serie;
};

// 30. Só começada: o primeiro episódio aos 40 %. Ainda não conta como vista, mas ficou a meio.
const comecada = de8().verEpisodio(1, '2026-03-10T20:00:03.120Z', 0.4);
verifica('só começada: T1 E1, faltam os 8', await aMeio(comecada), [[1, 1, 8, 0.05]]);
verifica('e não conta como vista', await leituraSerie(comecada), null);

// 31. Vistos três: o Stremio já está no quarto, à espera.
verifica('vistos três: T1 E4, faltam 5', await aMeio(vistosAte(3)), [[1, 4, 5, 0.375]]);
verifica('e contam os três, uma vez, com o tempo certo', await leituraSerie(vistosAte(3)), { episodios: 3, vezes: 1, data: '2026-03-12T20:48', minutos: 146 });

// 32. Vistos três e o quarto até metade.
verifica('o quarto até metade', await aMeio(vistosAte(3).verEpisodio(4, '2026-03-20T20:00:03.120Z', 0.5)), [[1, 4, 5, 0.438]]);

// 33. Fechar aos 75 %: o Stremio dá o episódio como visto, mas não passa ao seguinte.
verifica('fechado aos 75 %: vai-se no seguinte', await aMeio(vistosAte(2).verEpisodio(3, '2026-03-20T20:00:03.120Z', 0.75)), [[1, 4, 5, 0.375]]);

// 34. Tirada de "Continuar a ver", ou da biblioteca: não fica a meio.
verifica('tirada de "Continuar a ver"', await aMeio(vistosAte(3).dispensar()), []);
verifica('tirada a meio de um episódio', await aMeio(vistosAte(3).verEpisodio(4, '2026-03-20T20:00:03.120Z', 0.5).dispensar()), []);
verifica('tirada da biblioteca', await aMeio(vistosAte(3).tirarDaBiblioteca()), []);

// 35. Vista sem estar na biblioteca (temporária no Stremio): fica a meio.
verifica('fora da biblioteca', await aMeio(vistosAte(1, new Serie('tt0000001', { estreados: 8, naBiblioteca: false }))), [[1, 2, 7, 0.125]]);

// 36. Vista toda: acabou. E a rever a partir do princípio também não fica a meio, como nos filmes.
verifica('vista toda', await aMeio(vistosAte(8)), []);
verifica('vista toda e a rever', await aMeio(vistosAte(8).verEpisodio(1, '2026-06-01T20:00:03.120Z').verEpisodio(2, '2026-06-02T20:00:03.120Z', 0.5)), []);

// 37. Em dia com o que tinha estreado, até estrear outro.
const emDia = vistosAte(8);
const dez = deUmaTemporada(10, '2026-01-27'); // o oitavo a 17 de março, o dia em que foi visto, e o nono a 24
verifica('em dia: nada por ver', await aMeio(emDia, dez, Date.parse('2026-03-23T12:00:00Z')), []);
verifica('estreou outro: T1 E9, falta 1', await aMeio(emDia, dez, Date.parse('2026-03-24T12:00:00Z')), [[1, 9, 1, 0.889]]);

// 38. Marcada à mão sem nunca ter estado a dar: não está em "Continuar a ver".
verifica('episódios marcados, nunca vista', await aMeio(de8().marcarEpisodios(1, 5, '2024-02-01T00:00:00Z')), []);
verifica('a série inteira marcada', await aMeio(vistosAte(3).marcar('2026-04-02T10:00:09.100Z')), []);
verifica('vistos dois e marcada a temporada toda', await aMeio(vistosAte(2).marcarTemporada(8, '2024-02-19T00:00:00Z')), []);
verifica('vistos dois e marcados até ao quinto: passa ao sexto', await aMeio(vistosAte(2).marcarTemporada(5, '2024-01-29T00:00:00Z')), [[1, 6, 3, 0.625]]);

// 39. Sem os detalhes do Cinemeta: o episódio onde se vai e quanto se viu dele, sem saber quantos faltam.
verifica('sem Cinemeta', await aMeio(vistosAte(3).verEpisodio(4, '2026-03-20T20:00:03.120Z', 0.5), {}), [[1, 4, null, 0.5]]);
verifica('sem Cinemeta, em dia', await aMeio(vistosAte(8), {}), []);

// 40. Com várias temporadas: do fim de uma passa-se à primeira da outra, e os especiais (T0) ficam de fora.
const emCurso = (atual, ultimo) => [{ id: 'tt0000001', tipo: 'series', nome: 'tt0000001', quando: 1, atual, ultimo, parada: false }];
const variasTemporadas = { tt0000001: { n: 'Uma série', s: [[1, 7], [2, 13], [3, 13]], e: Array.from({ length: 33 }, (_, i) => 15000 + i) } };
const ver = (...x) => seriesAMeio(emCurso(...x), variasTemporadas, AGORA).map((s) => [s.nome, s.temporada, s.episodio, s.faltam]);
verifica('depois da T1 E7 vem a T2 E1', ver(null, { t: 1, e: 7 }), [['Uma série', 2, 1, 26]]);
verifica('a meio da segunda temporada', ver({ t: 2, e: 5, fracao: 0.5 }, { t: 2, e: 4 }), [['Uma série', 2, 5, 22]]);
verifica('a rever um episódio antigo, contam os mais adiantados', ver({ t: 1, e: 3, fracao: 0.5 }, { t: 2, e: 13 }), [['Uma série', 1, 3, 13]]);
verifica('um especial não tem lugar: só o episódio', ver({ t: 0, e: 2, fracao: 0.5 }, { t: 1, e: 7 }), [['Uma série', 0, 2, null]]);
verifica('um especial depois de tudo visto', ver({ t: 0, e: 2, fracao: 0.5 }, { t: 3, e: 13 }), [['Uma série', 0, 2, null]]);
const antes = JSON.stringify(emCurso(null, { t: 1, e: 7 }));
const lida = JSON.parse(antes);
seriesAMeio(lida, variasTemporadas, AGORA);
verifica('ler não muda o que foi lido', JSON.stringify(lida), antes);

// 41. A mesma série em dois catálogos: vai-se onde foi vista mais recentemente, contando os episódios dos dois.
const noTmdb2 = new Serie('tmdb:1396', { estreados: 8 }).verEpisodio(1, '2026-05-10T20:00:03.120Z', 0.4);
noTmdb2.item.state.video_id = 'tt0000001:1:5';
verifica('a meio, em dois catálogos', await aMeio({ item: [vistosAte(3).item, noTmdb2.item] }), [[1, 5, 4, 0.55]]);

// 42. Do Kitsu, o vídeo só traz o número do episódio, e o Cinemeta não conhece a série.
const doKitsu = new Serie('kitsu:12', { estreados: 8 }).verEpisodio(5, '2026-05-10T20:00:03.120Z', 0.4);
doKitsu.item.state.video_id = 'kitsu:12:5';
verifica('do Kitsu: só o episódio', await aMeio(doKitsu), [[null, 5, null, 0.4]]);
verifica('nada na biblioteca', seriesAMeio(await lerEmCurso(null), {}), []);

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
