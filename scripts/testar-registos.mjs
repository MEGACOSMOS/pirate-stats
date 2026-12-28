// Simula o que o Stremio grava quando alguém vê, revê, interrompe, marca e
// desmarca filmes e séries, e confirma que o painel lê bem cada caso.
// As regras do simulador são as do stremio-core (src/models/player.rs e
// src/types/library/library_item.rs), ramo development, outubro de 2026.
// Correr com: bun scripts/testar-registos.mjs
import { deflateSync } from 'node:zlib';
import { lerBiblioteca, lerSeries, acertarVezes, acertarEpisodios } from '../public/estatisticas.js';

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
  constructor(id, opcoes) {
    super(id, opcoes);
    this.item.type = 'series';
    this.item.state.lastWatched = this.item._ctime.replace('00Z', '07.345Z'); // a de quando foi para a biblioteca
  }
  marcarBit(n) {
    this.bits[(n - 1) >> 3] |= 1 << ((n - 1) % 8);
    this.item.state.watched = `${this.item._id}:1:${n}:${n}:${deflateSync(this.bits).toString('base64')}`;
  }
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

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
