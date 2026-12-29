// As contas das estatísticas. Este ficheiro é usado tanto pelo painel (no
// navegador) como pela extensão que corre no Cloudflare (src/worker.js), por
// isso não pode depender de nada que só exista num dos lados.

import { codigoDoPais, nomeDoPais } from './textos.js';

const DIAS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const posterDe = (id) => `https://images.metahub.space/poster/medium/${id}/img`;
export const fundoDe = (id) => `https://images.metahub.space/background/medium/${id}/img`;

const DIA = 86400000;
const instante = (v) => {
  const t = typeof v === 'string' && v ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};

// O id de um título é o do IMDb ("tt…"), que é o que o Cinemeta conhece. Há catálogos
// com outros ids (o do TMDB: "tmdb:603") mas cujos vídeos têm o do IMDb, que fica no
// registo: com ele, o título tem detalhes e não conta duas vezes se também foi visto a
// partir de outro catálogo. idApp é o id do catálogo, para o abrir na aplicação.
const IMDB = /^tt\d+$/;
export const imdbDoEpisodio = (video) => /^(tt\d+):\d+:\d+/.exec(video || '')?.[1] || null; // "tt0903747:5:16"
const identidade = (id, imdb) => (!IMDB.test(id) && IMDB.test(imdb || '') ? { id: imdb, idApp: id } : { id });

// Quantas vezes um filme foi visto. Regras do Stremio (stremio-core):
// - "visto" é só timesWatched > 0 (LibraryItem::watched). O flaggedWatched não
//   serve: desmarcar um filme põe timesWatched a 0 mas deixa flaggedWatched a 1.
// - Num filme, timesWatched só sobe na primeira vez que passa os 70 %: o
//   flaggedWatched só volta a 0 quando muda o vídeo, o que num filme não
//   acontece. Rever não conta. Por isso as revisões estimam-se pelo tempo total
//   a dar (overallTimeWatched) a dividir pela duração: ~0,9 = 1 vez, ~1,8 = 2.
// - A duração (duration) é a que o leitor registou para o stream que deu. Um
//   stream com a duração errada, mais curta do que o filme, multiplicava as
//   revisões: com a duração do filme no Cinemeta (minutos), conta a maior.
export function vezesVisto(s, { minutos = 0 } = {}) {
  const marcado = s.timesWatched || 0;
  if (marcado <= 0) return 0;
  const duracao = Math.max(s.duration || 0, (minutos || 0) * 60000);
  const pelaReproducao = duracao > 0 ? Math.floor((s.overallTimeWatched || 0) / duracao + 0.25) : 0;
  return Math.max(marcado, pelaReproducao);
}

// Volta a contar as vezes de cada filme visto com a duração do Cinemeta
// (metas[id].m, em minutos). Muda os filmes.
export function acertarVezes(vistos, metas = {}) {
  for (const f of vistos) {
    const estado = { timesWatched: f.marcado ?? f.vezes, duration: f.duracao, overallTimeWatched: f.tempoReal };
    f.vezes = vezesVisto(estado, { minutos: metas[f.id]?.m });
  }
  return vistos;
}

// Da biblioteca do Stremio (tal como vem da API) aos filmes vistos e aos que
// ficaram a meio. Contam também os filmes que já foram tirados da biblioteca,
// porque o histórico continua lá.
export function lerBiblioteca(itens) {
  const vistos = new Map();
  const porAcabar = new Map();
  for (const i of Array.isArray(itens) ? itens : []) {
    if (!i || i.type !== 'movie' || typeof i._id !== 'string') continue;
    const s = i.state || {};
    const quem = identidade(i._id, i.behaviorHints?.defaultVideoId);
    const filme = {
      ...quem,
      nome: i.name || quem.id,
      poster: i.poster || (quem.id.startsWith('tt') ? posterDe(quem.id) : null),
      vezes: vezesVisto(s),
      marcado: s.timesWatched || 0,
      quando: instante(s.lastWatched),
      adicionado: instante(i._ctime),
      duracao: s.duration || 0,
      tempoReal: s.overallTimeWatched || 0,
      progresso: s.duration ? Math.min(1, (s.timeOffset || 0) / s.duration) : 0,
      // Passou os 70 % a dar no leitor (true) ou foi só marcado à mão (false)? O Nuvio não o diz (null).
      reproduzido: s.overallTimeWatched == null ? null : s.overallTimeWatched > 0 && s.flaggedWatched !== 0,
    };
    const { id } = filme;
    if (filme.vezes > 0) vistos.set(id, vistos.has(id) ? juntarFilme(vistos.get(id), filme) : filme);
    else if ((s.timeOffset || 0) > 0 && (!i.removed || i.temp)) {
      if (!porAcabar.has(id) || maisRecenteQue(filme, porAcabar.get(id))) porAcabar.set(id, filme);
    }
  }
  const lista = [...vistos.values()];
  semDataCerta(lista);
  return { vistos: lista.sort(maisRecente), porAcabar: [...porAcabar.values()].filter((f) => !vistos.has(f.id)).sort(maisRecente) };
}

// Filmes sem data de visualização no fim; entre eles, a ordem é a da data
// que o Stremio tem (a da marcação ou importação).
export const maisRecente = (a, b) => (b.quando || 0) - (a.quando || 0)
  || (b.dataStremio || 0) - (a.dataStremio || 0);
export const maisAntigo = (a, b) => (!a.quando) - (!b.quando) || (a.quando || 0) - (b.quando || 0);

// Juntar o que se viu em várias contas (o Stremio e o Nuvio). Cada conta é lida
// à parte por lerBiblioteca, para os lotes de filmes marcados de uma vez serem
// os de cada uma (importar o histórico de uma para a outra faz um lote). Depois,
// um filme que está em mais de uma conta conta uma vez:
// - visto: o maior número de vezes (não se somam, porque um histórico importado
//   repetiria as mesmas vezes), a data mais recente em que foi mesmo visto, o
//   tempo a dar das duas (o Nuvio não o guarda);
// - a meio: só se não foi visto em nenhuma, com o progresso mais recente.
// Cada filme fica com f.em: as contas onde está, pela ordem em que vêm; e com
// f.app: a conta onde foi visto mais recentemente, onde abre ao clicar (uma data
// verdadeira ganha a uma data de lote, que só diz quando foi importado).
const maisTarde = (x, y) => (x && y ? Math.max(x, y) : x || y || null);
const maisCedo = (x, y) => (x && y ? Math.min(x, y) : x || y || null);
const nomeDe = (a, b) => [a.nome, b.nome].find((n) => n && n !== a.id) || a.nome;
const maisRecenteQue = (x, y) => (!!x.quando - !!y.quando || (x.quando || x.dataStremio || 0) - (y.quando || y.dataStremio || 0)) > 0;
// O que é igual ao juntar dois registos do mesmo filme ou da mesma série.
const juntarComum = (a, b) => {
  const { app, idApp } = maisRecenteQue(b, a) ? b : a;
  const quando = maisTarde(a.quando, b.quando);
  return {
    ...a,
    app,
    idApp,
    nome: nomeDe(a, b),
    poster: a.poster || b.poster,
    quando,
    dataStremio: quando ? undefined : maisTarde(a.dataStremio, b.dataStremio),
    adicionado: maisCedo(a.adicionado, b.adicionado),
    duracao: Math.max(a.duracao, b.duracao),
    tempoReal: (a.tempoReal || 0) + (b.tempoReal || 0),
    reproduzido: a.reproduzido || b.reproduzido,
  };
};
// Na mesma conta, um filme pode ter dois registos (de catálogos diferentes): o tempo a
// dar dos dois soma-se, e é por ele que se sabe se foi visto mais do que uma vez.
const juntarFilme = (a, b) => {
  const f = juntarComum(a, b);
  f.marcado = Math.max(a.marcado || 0, b.marcado || 0);
  f.vezes = Math.max(a.vezes, b.vezes, vezesVisto({ timesWatched: f.marcado, duration: f.duracao, overallTimeWatched: f.tempoReal }));
  return f;
};

export function juntarContas(contas) {
  const vistos = new Map();
  const porAcabar = new Map();
  for (const [conta, { vistos: v = [] }] of Object.entries(contas)) {
    for (const x of v) {
      const f = { ...x, em: [conta], app: conta };
      const a = vistos.get(f.id);
      vistos.set(f.id, a ? { ...juntarFilme(a, f), em: [...a.em, conta] } : f);
    }
  }
  for (const [conta, { porAcabar: p = [] }] of Object.entries(contas)) {
    for (const f of p) {
      if (vistos.has(f.id)) continue;
      const a = porAcabar.get(f.id);
      const recente = !a || (f.quando || 0) > (a.quando || 0) ? f : a;
      porAcabar.set(f.id, a
        ? { ...recente, nome: nomeDe(recente, recente === f ? a : f), poster: a.poster || f.poster, em: [...a.em, conta], app: recente === f ? conta : a.app }
        : { ...f, em: [conta], app: conta });
    }
  }
  return {
    vistos: [...vistos.values()].sort(maisRecente),
    porAcabar: [...porAcabar.values()].sort(maisRecente),
    series: juntarSeries(contas),
    emCurso: juntarEmCurso(contas),
  };
}

// Quando se marcam vários filmes como vistos de uma vez (ou o Stremio importa
// ou sincroniza a biblioteca), todos ficam com a data desse momento, e essa
// data não diz quando o filme foi visto: não entra nas contas por mês, dia e
// hora. Conta como lote uma série de 3 ou mais filmes com menos de 10 minutos
// entre cada um, ou 2 filmes com menos de 1 minuto. Dois filmes a 15 minutos
// (acabar um e reabrir outro já visto) mantêm as datas: o primeiro foi mesmo
// visto àquela hora. No Stremio sabe-se quais estiveram a dar no leitor
// (reproduzido): se for só um, a data é a de quando se viu e fica; os marcados à
// mão, basta estarem a menos de 10 minutos de outro para não terem data certa.
const LOTE_INTERVALO = 10 * 60 * 1000;
const LOTE_MINIMO = 3;
const PAR_INTERVALO = 60 * 1000;
// Há episódios de 5 minutos: nos episódios só conta como lote com menos de 2 entre cada.
const LOTE_EPISODIOS = 2 * 60 * 1000;
function semDataCerta(vistos, intervalo = LOTE_INTERVALO) {
  const comData = vistos.filter((f) => f.quando).sort((a, b) => a.quando - b.quando);
  const duvidosos = new Set();
  let serie = comData.slice(0, 1);
  const fecharSerie = () => {
    if (serie.length < 2) return;
    const parColado = serie.length === 2 && serie[1].quando - serie[0].quando < PAR_INTERVALO;
    const outros = serie.filter((f) => f.reproduzido !== false);
    const soUmADar = outros.length === 1 && outros[0].reproduzido;
    for (const f of serie) if (f.reproduzido === false) duvidosos.add(f);
    if ((serie.length >= LOTE_MINIMO || parColado) && !soUmADar) for (const f of outros) duvidosos.add(f);
  };
  for (let i = 1; i < comData.length; i++) {
    if (comData[i].quando - comData[i - 1].quando < intervalo) serie.push(comData[i]);
    else { fecharSerie(); serie = [comData[i]]; }
  }
  fecharSerie();
  for (const f of duvidosos) {
    f.dataStremio = f.quando;
    f.quando = null;
  }
}

// ——— Séries ———
//
// De cada série conta-se quantos episódios diferentes foram vistos:
// { id, tipo: 'series', nome, poster, episodios, vezes, quando, adicionado, duracao,
//   tempoReal, leituras: [{ episodios, quando, datas }] }, uma leitura por conta.
// - O Stremio guarda que episódios foram vistos, mas uma só data por série, a da
//   última vez que se viu (datas: null). Por isso, num ano, a série conta com
//   todos os seus episódios se essa data for desse ano — a regra dos filmes.
// - O Nuvio guarda a data de cada episódio (datas: [ms, …]), e aí o ano é exato.
//
// O que o Stremio grava em cada caso (stremio-core, library_item.rs e player.rs):
// - ver um episódio até aos 70 %: um bit, timesWatched + 1 e a data desse momento;
// - marcar um episódio ou uma temporada: só os bits. A data passa a ser a de ESTREIA
//   do episódio, se for mais recente do que a que lá estava, ou fica a de quando a
//   série foi para a biblioteca: não diz quando foi vista;
// - marcar a série inteira, no menu da biblioteca: timesWatched + 1 e a data de
//   agora, sem bits. Os episódios são os que já tinham estreado (acertarEpisodios),
//   e a data também não diz quando foram vistos;
// - ao mudar de episódio, soma outra vez a overallTimeWatched o tempo do anterior,
//   que já lá estava: o tempo a dar é metade do que lá está, contando com o do
//   último episódio (timeWatched), que ainda só foi somado uma vez.

// As datas de estreia são horas certas ou os primeiros minutos do dia, sem
// milésimos; as do leitor têm segundos e milésimos.
const pareceEstreia = (t) => t % 60000 === 0 || (t % 1000 === 0 && t % DIA < 3600000);

// Os episódios vistos no Stremio (state.watched) vêm como "<id do último>:<n>:<bits>":
// um bit por episódio, comprimidos com zlib e em base64 (stremio-watched-bitfield).
async function contarEpisodios(campo) {
  const bytes = Uint8Array.from(atob(campo.slice(campo.lastIndexOf(':') + 1)), (c) => c.charCodeAt(0));
  const claro = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  let n = 0;
  for (let b of new Uint8Array(await new Response(claro).arrayBuffer())) for (; b; b &= b - 1) n += 1;
  return n;
}

const eSerie = (tipo) => tipo === 'series' || tipo === 'anime';

export async function lerSeries(itens) {
  const lidas = await Promise.all((Array.isArray(itens) ? itens : []).map(async (i) => {
    if (!i || !eSerie(i.type) || typeof i._id !== 'string') return null;
    const s = i.state || {};
    const contador = s.timesWatched || 0;
    const tempo = ((s.overallTimeWatched || 0) + (s.timeWatched || 0)) / 2;
    const reproduzido = tempo > 0 || (s.timeOffset || 0) > 1 || contador > 1; // ou só marcada à mão
    let bits = null;
    if (s.watched) try { bits = await contarEpisodios(s.watched); } catch { /* fica o contador */ }
    // Sem os bits (registos antigos), vale o contador, que sobe um por episódio.
    const episodios = bits ?? contador;
    const inteira = !bits && contador === 1 && !reproduzido;
    if (!episodios && !inteira) return null;
    const data = instante(s.lastWatched);
    const certa = reproduzido && contador > 0 && data && !pareceEstreia(data);
    const quem = identidade(i._id, imdbDoEpisodio(s.video_id) || imdbDoEpisodio(s.watched));
    return {
      ...quem,
      tipo: 'series',
      nome: i.name || quem.id,
      poster: i.poster || (quem.id.startsWith('tt') ? posterDe(quem.id) : null),
      episodios: Math.max(1, episodios),
      // Cada episódio visto outra vez também sobe o contador: ~2 por episódio = vista duas
      // vezes. (Só um a mais pode ser o de marcar a série inteira.)
      vezes: contador - episodios > 1 ? Math.max(1, Math.floor(contador / Math.max(1, episodios) + 0.25)) : 1,
      inteira: inteira ? data || Date.now() : null, // quando foi marcada
      quando: certa ? data : null,
      dataStremio: certa ? null : data,
      adicionado: instante(i._ctime),
      duracao: s.duration || 0,
      tempoReal: tempo,
      reproduzido,
    };
  }));
  const porId = new Map();
  for (const s of lidas) if (s) porId.set(s.id, porId.has(s.id) ? juntarSerie(porId.get(s.id), s) : s);
  const series = [...porId.values()];
  semDataCerta(series, LOTE_EPISODIOS);
  for (const s of series) s.leituras = [{ episodios: s.episodios, quando: s.quando, datas: null, ...(s.inteira && { inteira: s.inteira }) }];
  return series.sort(maisEpisodios);
}

// As séries marcadas por inteiro contam os episódios que já tinham estreado quando
// foram marcadas (metas[id].e, do Cinemeta). Muda as séries.
export function acertarEpisodios(series, metas = {}) {
  for (const s of series) {
    if (!s.leituras.some((l) => l.inteira)) continue;
    for (const l of s.leituras) {
      if (l.inteira) l.episodios = Math.max(1, (metas[s.id]?.e || []).filter((dia) => dia * DIA <= l.inteira).length);
    }
    s.episodios = Math.max(...s.leituras.map((l) => l.episodios));
  }
  return series.sort(maisEpisodios);
}

// Séries de uma conta que guarda a data de cada episódio (o Nuvio):
// [{ id, idApp, nome, poster, adicionado, duracao, datas: [ms ou null, …] }]. Uma
// temporada marcada de uma vez fica sem datas, como os filmes marcados em lote.
export function lerSeriesComDatas(lista) {
  const episodios = lista.flatMap((s) => s.datas.map((quando) => ({ s, quando })));
  semDataCerta(episodios, LOTE_EPISODIOS);
  const certas = new Map(lista.map((s) => [s, []]));
  for (const e of episodios) if (e.quando) certas.get(e.s).push(e.quando);
  return lista.filter((s) => s.datas.length).map((s) => {
    const datas = certas.get(s).sort((a, b) => a - b);
    const quando = datas[datas.length - 1] || null;
    return {
      id: s.id, idApp: s.idApp, tipo: 'series', nome: s.nome || s.id, poster: s.poster || (s.id.startsWith('tt') ? posterDe(s.id) : null),
      episodios: s.datas.length, vezes: 1, quando, adicionado: maisCedo(s.adicionado, datas[0]), duracao: s.duracao || 0, tempoReal: 0,
      leituras: [{ episodios: s.datas.length, quando, datas }],
    };
  }).sort(maisEpisodios);
}

const maisEpisodios = (a, b) => b.episodios - a.episodios || maisRecente(a, b);

// Uma série que está nas duas contas conta uma vez, com o maior número de
// episódios (não se somam: os episódios importados de uma para a outra repetiam-se).
const juntarSerie = (a, b) => ({
  ...juntarComum(a, b),
  episodios: Math.max(a.episodios, b.episodios),
  vezes: Math.max(a.vezes || 1, b.vezes || 1),
  inteira: a.inteira && b.inteira ? Math.max(a.inteira, b.inteira) : null,
});

function juntarSeries(contas) {
  const series = new Map();
  for (const [conta, { series: lista = [] }] of Object.entries(contas)) {
    for (const x of lista) {
      const s = { ...x, em: [conta], app: conta };
      const a = series.get(s.id);
      series.set(s.id, a ? { ...juntarSerie(a, s), leituras: [...a.leituras, ...s.leituras], em: [...a.em, conta] } : s);
    }
  }
  return [...series.values()].sort(maisEpisodios);
}

// ——— Séries por acabar ———
//
// Onde se vai em cada série: { id, idApp, tipo, nome, poster, quando, atual, ultimo, parada }.
// - atual: o episódio que ficou a meio, ou que está à espera, { t, e, fracao }: a temporada,
//   o episódio e que parte dele já se viu;
// - ultimo: o mais adiantado dos episódios já vistos, { t, e };
// - parada: não é para mostrar, porque foi tirada de "Continuar a ver" ou da biblioteca.
//
// No Stremio, está por acabar o que ele tem em "Continuar a ver" (stremio-core,
// is_in_continue_watching): o que está na biblioteca com timeOffset > 0.
// - Passados os 90 % de um episódio, salta para o seguinte, com timeOffset = 1. Se o
//   seguinte ainda não estreou, fica no mesmo, com 0: a série está em dia, até estrear outro.
// - Tirar uma série de "Continuar a ver" também põe 0, mas num episódio que não foi visto.
// O mais adiantado dos vistos vem no princípio de state.watched ("tt0903747:5:16:62:…").
const episodioDe = (video) => {
  const m = /^(?:tt\d+|[a-z]+:\d+):(\d+)(?::(\d+))?$/i.exec(video || ''); // "tt0903747:5:16" ou "kitsu:12:5"
  if (!m) return null;
  return m[2] === undefined ? { t: null, e: +m[1] } : { t: +m[1], e: +m[2] };
};
const mesmoEpisodio = (a, b) => !!a && !!b && a.t === b.t && a.e === b.e;
const maisAdiantado = (a, b) => (!a || !b ? a || b : (b.t - a.t || b.e - a.e) > 0 ? b : a);

export async function lerEmCurso(itens) {
  const lidas = await Promise.all((Array.isArray(itens) ? itens : []).map(async (i) => {
    if (!i || !eSerie(i.type) || typeof i._id !== 'string') return null;
    const s = i.state || {};
    let ultimo = null;
    if (s.watched) {
      try { if (await contarEpisodios(s.watched)) ultimo = episodioDe(s.watched.split(':').slice(0, -2).join(':')); } catch { /* não se sabe */ }
    }
    const video = episodioDe(s.video_id);
    const jaVisto = mesmoEpisodio(video, ultimo);
    const atual = (s.timeOffset || 0) > 0 && !jaVisto
      ? { t: null, e: null, ...video, fracao: s.timeOffset > 1 && s.duration ? Math.min(1, s.timeOffset / s.duration) : 0 }
      : null;
    if (!atual && !ultimo && !(s.timesWatched > 0)) return null; // nunca foi vista
    const quem = identidade(i._id, imdbDoEpisodio(s.video_id) || imdbDoEpisodio(s.watched));
    const data = instante(s.lastWatched);
    const aDar = (s.overallTimeWatched || 0) > 0 || (s.timeOffset || 0) > 1; // ou só marcada à mão, e a data não é a de quando se viu
    return {
      ...quem,
      tipo: 'series',
      nome: i.name || quem.id,
      poster: i.poster || (quem.id.startsWith('tt') ? posterDe(quem.id) : null),
      quando: aDar ? data : null,
      dataStremio: aDar ? undefined : data,
      atual,
      ultimo,
      parada: (!!i.removed && !i.temp) || (!atual && !jaVisto),
    };
  }));
  const series = new Map();
  for (const s of lidas) if (s) series.set(s.id, series.has(s.id) ? juntarCurso(series.get(s.id), s) : s);
  return [...series.values()].sort(maisRecente);
}

// A mesma série em dois sítios: vai-se onde foi vista mais recentemente, e um episódio
// visto em qualquer deles está visto (se era o que estava à espera, passa-se à frente).
const juntarCurso = (a, b) => {
  const [recente, outro] = maisRecenteQue(b, a) ? [b, a] : [a, b];
  const { atual } = recente;
  const jaVisto = atual && !atual.fracao && outro.ultimo && maisAdiantado(outro.ultimo, atual) === outro.ultimo;
  return {
    ...recente, nome: nomeDe(recente, outro), poster: recente.poster || outro.poster,
    atual: jaVisto ? null : atual, ultimo: maisAdiantado(a.ultimo, b.ultimo),
  };
};

function juntarEmCurso(contas) {
  const series = new Map();
  for (const [conta, { emCurso = [] }] of Object.entries(contas)) {
    for (const x of emCurso) {
      const s = { ...x, em: [conta], app: conta };
      const a = series.get(s.id);
      series.set(s.id, a ? { ...juntarCurso(a, s), em: [...a.em, conta] } : s);
    }
  }
  return [...series.values()].sort(maisRecente);
}

// O lugar de um episódio na série toda, a contar de 1 (0 se não se souber), e o episódio que
// está num lugar. temporadas: [[1, 7], [2, 13]], quantos episódios tem cada uma.
const lugarDe = (temporadas, x) => {
  let antes = 0;
  for (const [t, quantos] of temporadas) {
    if (t === x?.t) return x.e >= 1 && x.e <= quantos ? antes + x.e : 0;
    antes += quantos;
  }
  return 0;
};
const episodioEm = (temporadas, lugar) => {
  for (const [t, quantos] of temporadas) {
    if (lugar <= quantos) return { t, e: lugar };
    lugar -= quantos;
  }
  return null;
};

// Quantos episódios já estrearam (metas[id].e, os dias em que cada um estreou).
const estreadosDe = (m, agora) => (m.e || []).filter((dia) => dia * DIA <= agora).length;

// As que têm mesmo episódios por ver: o que o Cinemeta sabe de cada uma (metas[id].s, os
// episódios de cada temporada, e metas[id].e, os dias em que estrearam) diz qual é o
// seguinte e quantos faltam, a contar com ele. Uma série já vista até ao fim que se está a
// ver outra vez não fica por acabar, como nos filmes.
export function seriesAMeio(emCurso, metas = {}, agora = Date.now()) {
  const lista = [];
  for (const { atual, ultimo, parada, ...serie } of emCurso || []) {
    if (parada) continue;
    const m = metas[serie.id] || {};
    if (m.n && serie.nome === serie.id) serie.nome = m.n;
    const temporadas = m.s || [];
    const estreados = estreadosDe(m, agora);
    const [aqui, ate] = [lugarDe(temporadas, atual), lugarDe(temporadas, ultimo)];
    if (estreados && (atual ? aqui : ate)) {
      if (ate >= estreados) continue;
      const vistos = Math.max(ate, aqui - 1);
      const seguinte = atual || episodioEm(temporadas, vistos + 1);
      lista.push({
        ...serie, temporada: seguinte.t, episodio: seguinte.e, faltam: Math.max(1, estreados - vistos),
        progresso: Math.min(1, (vistos + (aqui === vistos + 1 ? atual.fracao : 0)) / estreados),
      });
    } else if (atual) {
      lista.push({ ...serie, temporada: atual.t, episodio: atual.e, faltam: null, progresso: atual.fracao });
    }
  }
  return lista.sort(maisRecente);
}

// Quantos episódios de uma série contam para um ano.
export function episodiosEm(serie, ano, fuso = 'UTC') {
  const doAno = (ms) => !!ms && partes(ms, fuso).ano === ano;
  return Math.max(0, ...serie.leituras.map((l) => (l.datas ? l.datas.filter(doAno).length : doAno(l.quando) ? l.episodios : 0)));
}

// Junta a cada série o que o Cinemeta sabe dela e soma tudo. A mais longa é a que tem mais
// episódios (aoTodo: os que já estrearam, vistos ou não), e não a de episódios mais compridos.
export function resumoSeries(series, metas = {}, agora = Date.now()) {
  for (const s of series) {
    const m = metas[s.id] || {};
    comDetalhes(s, m);
    s.minutos = m.m || Math.round(s.duracao / 60000) || 0; // de cada episódio
    const estreados = estreadosDe(m, agora);
    s.aoTodo = estreados && Math.max(estreados, s.episodios);
    if (m.n && s.nome === s.id) s.nome = m.n;
  }
  return {
    ...extremos(series, (s) => s.aoTodo),
    total: series.length,
    episodios: series.reduce((n, s) => n + s.episodios, 0),
    minutos: series.reduce((n, s) => n + s.episodios * s.minutos * (s.vezes || 1), 0),
    tempoReal: series.reduce((n, s) => n + (s.tempoReal || 0), 0),
    desde: series.reduce((d, s) => maisCedo(d, maisCedo(s.quando, s.adicionado)), null),
    lista: series,
  };
}

// Partes de uma data no fuso horário de quem vê (o Cloudflare corre em UTC).
const formatadores = new Map();
export function partes(ms, fuso) {
  let f = formatadores.get(fuso);
  if (!f) {
    const opcoes = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23', weekday: 'short' };
    try { f = new Intl.DateTimeFormat('en-US', { ...opcoes, timeZone: fuso || 'UTC' }); }
    catch { f = new Intl.DateTimeFormat('en-US', { ...opcoes, timeZone: 'UTC' }); }
    formatadores.set(fuso, f);
  }
  const p = {};
  for (const x of f.formatToParts(ms)) p[x.type] = x.value;
  return { ano: +p.year, mes: +p.month, dia: +p.day, hora: +p.hour % 24, semana: DIAS_EN.indexOf(p.weekday) };
}

const contar = (mapa, chave, n = 1) => mapa.set(chave, (mapa.get(chave) || 0) + n);
const doMaior = (a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'pt');

// Quando se viu cada título (filme ou série): por mês, ano, dia da semana e hora.
function porData(titulos, { fuso = 'UTC', agora = Date.now() } = {}) {
  const anoAtual = partes(agora, fuso).ano;
  const porMes = new Map();
  const porAno = new Map();
  const porSemana = Array(7).fill(0);
  const porHora = Array(24).fill(0);
  let esteAno = 0;
  let semData = 0;
  for (const f of titulos) {
    if (!f.quando) { semData += 1; continue; }
    const p = partes(f.quando, fuso);
    contar(porMes, `${p.ano}-${String(p.mes).padStart(2, '0')}`);
    contar(porAno, p.ano);
    porSemana[p.semana] += 1;
    porHora[p.hora] += 1;
    if (p.ano === anoAtual) esteAno += 1;
  }
  return {
    anoAtual,
    esteAno,
    semData,
    porMes: new Map([...porMes].sort()),
    porAno: new Map([...porAno].sort((a, b) => a[0] - b[0])),
    porSemana,
    porHora,
    melhorMes: [...porMes].sort(doMaior)[0] || null,
    diaFavorito: porSemana.indexOf(Math.max(...porSemana)),
    horaFavorita: porHora.indexOf(Math.max(...porHora)),
  };
}

// O que dá para saber só com a biblioteca do Stremio, sem pedir mais nada a
// ninguém. É o que a extensão mostra dentro do próprio Stremio.
export function resumoBase(vistos, { fuso = 'UTC', agora = Date.now() } = {}) {
  const datas = porData(vistos, { fuso, agora });
  let tempoReal = 0;
  let desde = null;
  for (const f of vistos) {
    tempoReal += f.tempoReal;
    for (const t of [f.quando, f.adicionado]) if (t && (desde === null || t < desde)) desde = t;
  }
  return {
    ...datas,
    total: vistos.length,
    vezesTotal: vistos.reduce((s, f) => s + f.vezes, 0),
    revistos: vistos.filter((f) => f.vezes > 1).length,
    maisRevistos: vistos.filter((f) => f.vezes > 1).sort((a, b) => b.vezes - a.vezes || (b.quando || 0) - (a.quando || 0)).slice(0, 10),
    ultimos: vistos.filter((f) => f.quando).slice(0, 10),
    tempoReal,
    desde,
    vistosEsteAno: vistos.filter((f) => f.quando && partes(f.quando, fuso).ano === datas.anoAtual),
  };
}

// Do "142 min" (ou "2h 22min", ou "57S min") do Cinemeta a minutos.
export function minutos(texto) {
  if (!texto) return 0;
  const h = /(\d+)\s*h/i.exec(texto);
  const m = /(\d+)\s*s?\s*min/i.exec(texto);
  return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0) || (/^\s*(\d+)\s*$/.test(texto) ? +texto : 0);
}

// Alguns nomes vêm com entidades de HTML ("Jack O&apos;Connell").
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const semEntidades = (x) => String(x).replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (tudo, dec, hex, nome) => {
  if (nome) return ENTIDADES[nome.toLowerCase()] ?? tudo;
  const n = dec ? Number(dec) : parseInt(hex, 16);
  return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : tudo;
});

// O mesmo género e o mesmo país com nomes diferentes (há títulos com os do TMDB).
const GENEROS_IGUAIS = {
  'Science Fiction': ['Sci-Fi'], 'Sci-Fi & Fantasy': ['Sci-Fi', 'Fantasy'], 'Action & Adventure': ['Action', 'Adventure'],
  'War & Politics': ['War'], Kids: ['Family'], Reality: ['Reality-TV'], Talk: ['Talk-Show'], 'TV Movie': [],
};
const PAISES_IGUAIS = {
  USA: 'United States', 'United States of America': 'United States', UK: 'United Kingdom', Korea: 'South Korea',
  Czechia: 'Czech Republic', 'Russian Federation': 'Russia', 'Federal Republic of Yugoslavia': 'Yugoslavia',
};

// Uma minissérie com a duração de todos os episódios juntos ("Pride and Prejudice",
// 327 min, 6 episódios): nenhum episódio tem duas horas e meia.
const minutosPorEpisodio = (m, episodios) => (episodios > 1 && m >= 150 && m / episodios >= 20 ? Math.round(m / episodios) : m);

// Detalhes de um filme ou de uma série no Cinemeta, reduzidos ao que as contas usam.
// Nas séries, "e" são os dias (desde 1970) em que estrearam os episódios, e "s" quantos tem
// cada temporada: [[1, 7], [2, 13]]. Os especiais (temporada 0) ficam de fora.
export function resumirMeta(meta) {
  if (!meta) return {};
  const lista = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(/\s*,\s*/) : []).filter(Boolean).map(semEntidades);
  const unicos = (v) => [...new Set(v)];
  const ano = parseInt(meta.year || meta.releaseInfo, 10);
  const nota = parseFloat(meta.imdbRating);
  const episodios = (Array.isArray(meta.videos) ? meta.videos : []).filter((v) => v?.season > 0);
  const estreias = episodios.map((v) => instante(v.released || v.firstAired)).filter(Boolean).map((t) => Math.floor(t / DIA)).sort((a, b) => a - b);
  const temporadas = new Map();
  for (const v of episodios) contar(temporadas, v.season);
  return {
    n: meta.name ? semEntidades(meta.name) : undefined,
    a: Number.isFinite(ano) ? ano : undefined,
    g: unicos(lista(meta.genres || meta.genre).flatMap((g) => GENEROS_IGUAIS[g] || g)),
    d: unicos(lista(meta.director)),
    c: unicos(lista(meta.cast)).slice(0, 6),
    p: unicos(lista(meta.country).map((p) => PAISES_IGUAIS[p] || p)),
    r: Number.isFinite(nota) && nota > 0 ? nota : undefined,
    m: minutosPorEpisodio(minutos(meta.runtime), episodios.length) || undefined,
    e: estreias.length ? estreias : undefined,
    s: temporadas.size ? [...temporadas].sort((a, b) => a[0] - b[0]) : undefined,
  };
}

// O ano de estreia. O Cinemeta dá muitas vezes o ano em que o filme chegou aos Estados
// Unidos ("City of God", 2004): vale o mais antigo entre esse e o da primeira
// apresentação, na Wikidata (metas[id].w, de wikidata.js).
const anoDe = (m) => (m.w && !(m.a < m.w) ? m.w : m.a);

// O país de cada título: um só, para que as contas somem certo. O Cinemeta dá todos os que
// puseram dinheiro ou trabalho nele ("Dune: Part Two", sete). Dos que a Wikidata também dá
// (metas[id].o, { código: peso }), fica o que pesa mais; o primeiro da lista do Cinemeta tem uma
// pequena vantagem. Se ela não conhecer o título, ou não derem nenhum em comum, fica esse.
const VANTAGEM = 0.25;
function paisesDe({ p = [], o }) {
  const pesos = o && !Array.isArray(o) ? o : {}; // até à versão 1.12, era só a lista dos códigos
  const nomes = [...new Set(p.map(nomeDoPais))];
  const comuns = nomes.length ? nomes.filter((x) => codigoDoPais(x) in pesos) : Object.keys(pesos).filter((c) => /^[A-Z]{2}$/.test(c)).map(nomeDoPais);
  if (!comuns.length) return nomes.slice(0, 1);
  const pesoDe = (x) => pesos[codigoDoPais(x)] + (x === nomes[0] ? VANTAGEM : 0);
  return [...comuns].sort((a, b) => pesoDe(b) - pesoDe(a)).slice(0, 1);
}
export const anoEPaises = (m = {}) => ({ ano: anoDe(m), paises: paisesDe(m) });

// Junta a um filme ou a uma série o que se sabe dele.
const comDetalhes = (x, m) => Object.assign(x, {
  ...anoEPaises(m), nota: m.r, generos: m.g || [], realizadores: m.d || [], elenco: m.c || [],
});

// Géneros, décadas, realizadores, atores e países dos títulos (já com os detalhes),
// e a nota média.
function porCategoria(titulos) {
  const generos = new Map();
  const decadas = new Map();
  const realizadores = new Map();
  const atores = new Map();
  const paises = new Map();
  for (const f of titulos) {
    for (const g of f.generos) contar(generos, g);
    for (const d of f.realizadores) contar(realizadores, d);
    for (const c of f.elenco) contar(atores, c);
    for (const p of f.paises) contar(paises, p);
    if (f.ano) contar(decadas, Math.floor(f.ano / 10) * 10);
  }
  const comNota = titulos.filter((f) => f.nota);
  return {
    generos: [...generos].sort(doMaior),
    decadas: [...decadas].sort((a, b) => a[0] - b[0]),
    realizadores: [...realizadores].sort(doMaior),
    atores: [...atores].sort(doMaior),
    paises: [...paises].sort(doMaior),
    notaMedia: comNota.length ? comNota.reduce((s, f) => s + f.nota, 0) / comNota.length : null,
  };
}

// O melhor e o pior (pela nota), o mais longo, o mais curto e o mais antigo de uma lista de
// filmes ou de séries, já com os detalhes. Com o mesmo tamanho, desempatam os minutos.
function extremos(titulos, tamanho) {
  const porNota = titulos.filter((x) => x.nota).sort((a, b) => b.nota - a.nota || a.nome.localeCompare(b.nome, 'pt'));
  const porTamanho = titulos.filter(tamanho).sort((a, b) => tamanho(b) - tamanho(a) || b.minutos - a.minutos);
  const porAno = titulos.filter((x) => x.ano).sort((a, b) => a.ano - b.ano);
  return {
    melhor: porNota[0] || null,
    pior: porNota[porNota.length - 1] || null,
    maisLongo: porTamanho[0] || null,
    maisCurto: porTamanho[porTamanho.length - 1] || null,
    maisAntigo: porAno[0] || null,
  };
}

// As estatísticas gerais: filmes e séries juntos. Cada série conta como um título,
// por muitos episódios que se tenham visto, na data em que foi vista pela última
// vez. `vistos` tem de vir de resumoCompleto e `series` de resumoSeries.
export function resumoGeral(vistos, series, opcoes) {
  const titulos = [...vistos, ...series].sort(maisRecente);
  return { titulos, ...porData(titulos, opcoes), ...porCategoria(titulos) };
}

// Tudo o resto sobre os filmes: géneros, décadas, realizadores, atores, países e notas.
// `metas` é { id: resumirMeta(...) } para os filmes que o Cinemeta conhece.
export function resumoCompleto(vistos, metas, opcoes) {
  const base = resumoBase(vistos, opcoes);
  let minutosVistos = 0;
  for (const f of vistos) {
    const m = metas[f.id] || {};
    comDetalhes(f, m);
    f.minutos = m.m || Math.round(f.duracao / 60000) || 0;
    if (m.n && /^tt\d+$/.test(f.nome)) f.nome = m.n;
    minutosVistos += f.minutos * f.vezes;
  }
  return {
    ...base,
    ...porCategoria(vistos),
    ...extremos(vistos, (f) => f.minutos),
    minutosVistos,
  };
}

export const horasDe = (ms) => Math.round(ms / 3600000);

// ——— A retrospetiva do ano ———

// O ano da retrospetiva que está a decorrer: em dezembro, a do próprio ano; em
// janeiro, ainda a do ano que acabou. No resto do ano não há nenhuma.
export function anoDaRetrospetiva(agora = Date.now(), fuso = 'UTC') {
  const p = partes(agora, fuso);
  if (p.mes === 12) return p.ano;
  if (p.mes === 1) return p.ano - 1;
  return null;
}

// Os perfis de quem vê, do mais marcado para o menos: o primeiro que passa o
// seu limite ganha (pela distância ao limite); senão, "eclético".
const PERFIS = [
  ['noite', (x) => x.noite / 0.5],
  ['fim_de_semana', (x) => x.fimDeSemana / 0.55],
  ['maratona', (x) => Math.max(x.maxDia / 3, x.sequencia / 4)],
  ['classicos', (x) => x.antigos / 0.35],
  ['estreias', (x) => x.recentes / 0.4],
];

// O perfil, a partir dos filmes do ano ({ f, p: partes da data }), e os traços: quanto
// há de cada perfil (1 = o bastante para ser esse; ganha o maior).
function perfilDe(doAno, ano) {
  const porDia = new Map(); // dia (em dias desde 1970) → filmes
  for (const { p } of doAno) contar(porDia, Date.UTC(p.ano, p.mes - 1, p.dia) / 86400000);
  let sequencia = 0;
  let corrida = 0;
  let antes = null;
  for (const d of [...porDia.keys()].sort((a, b) => a - b)) {
    corrida = d - 1 === antes ? corrida + 1 : 1;
    sequencia = Math.max(sequencia, corrida);
    antes = d;
  }
  const parte = (lista, conta) => (lista.length ? lista.filter(conta).length / lista.length : 0);
  const comAno = doAno.filter((x) => x.f.ano);
  const indicadores = {
    noite: parte(doAno, ({ p }) => p.hora >= 22 || p.hora < 5),
    fimDeSemana: parte(doAno, ({ p }) => p.semana >= 5),
    maxDia: Math.max(0, ...porDia.values()),
    sequencia,
    antigos: parte(comAno, ({ f }) => f.ano < 1980),
    recentes: parte(comAno, ({ f }) => f.ano >= ano - 1),
  };
  const tracos = PERFIS.map(([nome, nota]) => ({ nome, valor: nota(indicadores) }));
  const [maior] = tracos.filter((x) => x.valor >= 1).sort((a, b) => b.valor - a.valor);
  return { perfil: maior?.nome || 'ecletico', tracos, sequencia };
}

// A idade de cinema: a de quem tinha 18 anos quando estreou o título do meio (metade é mais
// antiga, metade mais recente). Com menos de 5 títulos não diz nada.
function idadeDeCinema(titulos, ano) {
  const anos = titulos.map((x) => x.ano).filter((a) => a && a <= ano).sort((a, b) => a - b);
  if (anos.length < 5) return null;
  const meio = anos[Math.floor((anos.length - 1) / 2)];
  return { meio, idade: 18 + ano - meio };
}

// Tudo o que a retrospetiva mostra de um ano. `vistos` tem de vir de
// resumoCompleto e `series` de resumoSeries (que juntam os géneros, a nota e a
// duração). Cada filme conta no ano em que foi visto pela última vez (é a data
// que o Stremio e o Nuvio guardam); os marcados em lote, sem data certa, ficam
// de fora. Os episódios contam pela regra de episodiosEm.
export function retrospetiva(vistos, ano, { fuso = 'UTC', series = [] } = {}) {
  const doAno = vistos.filter((f) => f.quando).map((f) => ({ f, p: partes(f.quando, fuso) }))
    .filter((x) => x.p.ano === ano).sort((a, b) => a.f.quando - b.f.quando);
  const filmes = doAno.map((x) => x.f);
  const seriesDoAno = series.map((s) => ({ ...s, episodiosAno: episodiosEm(s, ano, fuso) }))
    .filter((s) => s.episodiosAno).sort((a, b) => b.episodiosAno - a.episodiosAno || maisRecente(a, b));

  // O género mais visto: o que está em mais filmes e séries (cada série conta uma vez).
  const generos = new Map();
  const juntar = (lista, campo) => {
    for (const x of lista) for (const g of x.generos || []) {
      if (!generos.has(g)) generos.set(g, { nome: g, filmes: [], series: [] });
      generos.get(g)[campo].push(x);
    }
  };
  juntar(filmes, 'filmes');
  juntar(seriesDoAno, 'series');
  const titulos = (g) => g.filmes.length + g.series.length;

  const top = [...filmes].sort((a, b) => b.vezes - a.vezes || (b.nota || 0) - (a.nota || 0) || b.quando - a.quando);
  const meses = Array(12).fill(0); // filmes em cada mês
  for (const { p } of doAno) meses[p.mes - 1] += 1;
  const todos = [...filmes, ...seriesDoAno];
  const { realizadores, atores, paises } = porCategoria(todos.map((x) => ({ generos: [], realizadores: [], elenco: [], paises: [], ...x })));
  return {
    ano,
    filmes,
    total: filmes.length,
    anoAntes: vistos.filter((f) => f.quando && partes(f.quando, fuso).ano === ano - 1).length,
    meses,
    // Só é "o mais visto" quem aparece em mais do que um título.
    ator: atores[0]?.[1] > 1 ? atores[0] : null,
    realizador: realizadores[0]?.[1] > 1 ? realizadores[0] : null,
    paises,
    idade: idadeDeCinema(todos, ano),
    series: seriesDoAno,
    episodios: seriesDoAno.reduce((n, s) => n + s.episodiosAno, 0),
    minutos: filmes.reduce((n, f) => n + (f.minutos || 0), 0) + seriesDoAno.reduce((n, s) => n + s.episodiosAno * (s.minutos || 0), 0),
    generos: [...generos.values()].sort((a, b) => titulos(b) - titulos(a) || b.filmes.length - a.filmes.length || a.nome.localeCompare(b.nome, 'pt')),
    // Os mais vistos: só há se algum foi visto mais do que uma vez.
    maisVistos: top.filter((f) => f.vezes > 1).slice(0, 4),
    top: top.slice(0, 5),
    ...(filmes.length >= 3 ? perfilDe(doAno, ano) : { perfil: null, tracos: [], sequencia: 0 }), // com menos filmes não diz nada
  };
}
