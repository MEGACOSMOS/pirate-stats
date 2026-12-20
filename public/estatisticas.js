// As contas das estatísticas. Este ficheiro é usado tanto pelo painel (no
// navegador) como pela extensão que corre no Cloudflare (src/worker.js), por
// isso não pode depender de nada que só exista num dos lados.

const DIAS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const posterDe = (id) => `https://images.metahub.space/poster/medium/${id}/img`;
export const fundoDe = (id) => `https://images.metahub.space/background/medium/${id}/img`;

const instante = (v) => {
  const t = typeof v === 'string' && v ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};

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
// - revisoes: false conta cada filme visto uma vez, para quem não quer a estimativa.
export function vezesVisto(s, { minutos = 0, revisoes = true } = {}) {
  const marcado = s.timesWatched || 0;
  if (marcado <= 0) return 0;
  if (!revisoes) return 1;
  const duracao = Math.max(s.duration || 0, (minutos || 0) * 60000);
  const pelaReproducao = duracao > 0 ? Math.floor((s.overallTimeWatched || 0) / duracao + 0.25) : 0;
  return Math.max(marcado, pelaReproducao);
}

// Volta a contar as vezes de cada filme visto com a duração do Cinemeta
// (metas[id].m, em minutos) e a opção de contar revisões. Muda os filmes.
export function acertarVezes(vistos, metas = {}, { revisoes = true } = {}) {
  for (const f of vistos) {
    const estado = { timesWatched: f.marcado ?? f.vezes, duration: f.duracao, overallTimeWatched: f.tempoReal };
    f.vezes = vezesVisto(estado, { minutos: metas[f.id]?.m, revisoes });
  }
  return vistos;
}

// Da biblioteca do Stremio (tal como vem da API) aos filmes vistos e aos que
// ficaram a meio. Contam também os filmes que já foram tirados da biblioteca,
// porque o histórico continua lá.
export function lerBiblioteca(itens) {
  const vistos = [];
  const porAcabar = [];
  for (const i of Array.isArray(itens) ? itens : []) {
    if (!i || i.type !== 'movie' || typeof i._id !== 'string') continue;
    const s = i.state || {};
    const filme = {
      id: i._id,
      nome: i.name || i._id,
      poster: i.poster || (i._id.startsWith('tt') ? posterDe(i._id) : null),
      vezes: vezesVisto(s),
      marcado: s.timesWatched || 0,
      quando: instante(s.lastWatched),
      adicionado: instante(i._ctime),
      duracao: s.duration || 0,
      tempoReal: s.overallTimeWatched || 0,
      progresso: s.duration ? Math.min(1, (s.timeOffset || 0) / s.duration) : 0,
    };
    if (filme.vezes > 0) vistos.push(filme);
    else if ((s.timeOffset || 0) > 0 && (!i.removed || i.temp)) porAcabar.push(filme);
  }
  semDataCerta(vistos);
  return { vistos: vistos.sort(maisRecente), porAcabar: porAcabar.sort(maisRecente) };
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

export function juntarContas(contas) {
  const vistos = new Map();
  const porAcabar = new Map();
  for (const [conta, { vistos: v = [] }] of Object.entries(contas)) {
    for (const f of v) {
      const a = vistos.get(f.id);
      vistos.set(f.id, !a ? { ...f, em: [conta], app: conta } : {
        ...a,
        app: maisRecenteQue(f, a) ? conta : a.app,
        nome: nomeDe(a, f),
        poster: a.poster || f.poster,
        vezes: Math.max(a.vezes, f.vezes),
        marcado: Math.max(a.marcado || 0, f.marcado || 0),
        quando: maisTarde(a.quando, f.quando),
        dataStremio: maisTarde(a.dataStremio, f.dataStremio),
        adicionado: maisCedo(a.adicionado, f.adicionado),
        duracao: Math.max(a.duracao, f.duracao),
        tempoReal: a.tempoReal + f.tempoReal,
        em: [...a.em, conta],
      });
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
  for (const f of vistos.values()) if (f.quando) delete f.dataStremio;
  return { vistos: [...vistos.values()].sort(maisRecente), porAcabar: [...porAcabar.values()].sort(maisRecente) };
}

// Quando se marcam vários filmes como vistos de uma vez (ou o Stremio importa
// ou sincroniza a biblioteca), todos ficam com a data desse momento, e essa
// data não diz quando o filme foi visto: não entra nas contas por mês, dia e
// hora. Conta como lote uma série de 3 ou mais filmes com menos de 10 minutos
// entre cada um, ou 2 filmes com menos de 1 minuto. Dois filmes a 15 minutos
// (acabar um e reabrir outro já visto) mantêm as datas: o primeiro foi mesmo
// visto àquela hora.
const LOTE_INTERVALO = 10 * 60 * 1000;
const LOTE_MINIMO = 3;
const PAR_INTERVALO = 60 * 1000;
function semDataCerta(vistos) {
  const comData = vistos.filter((f) => f.quando).sort((a, b) => a.quando - b.quando);
  const duvidosos = new Set();
  let serie = comData.slice(0, 1);
  const fecharSerie = () => {
    const parColado = serie.length === 2 && serie[1].quando - serie[0].quando < PAR_INTERVALO;
    if (serie.length >= LOTE_MINIMO || parColado) for (const f of serie) duvidosos.add(f);
  };
  for (let i = 1; i < comData.length; i++) {
    if (comData[i].quando - comData[i - 1].quando < LOTE_INTERVALO) serie.push(comData[i]);
    else { fecharSerie(); serie = [comData[i]]; }
  }
  fecharSerie();
  for (const f of duvidosos) {
    f.dataStremio = f.quando;
    f.quando = null;
  }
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

// O que dá para saber só com a biblioteca do Stremio, sem pedir mais nada a
// ninguém. É o que a extensão mostra dentro do próprio Stremio.
export function resumoBase(vistos, { fuso = 'UTC', agora = Date.now() } = {}) {
  const anoAtual = partes(agora, fuso).ano;
  const porMes = new Map();
  const porAno = new Map();
  const porSemana = Array(7).fill(0);
  const porHora = Array(24).fill(0);
  let tempoReal = 0;
  let desde = null;
  let esteAno = 0;
  for (const f of vistos) {
    tempoReal += f.tempoReal;
    for (const t of [f.quando, f.adicionado]) if (t && (desde === null || t < desde)) desde = t;
    if (!f.quando) continue;
    const p = partes(f.quando, fuso);
    contar(porMes, `${p.ano}-${String(p.mes).padStart(2, '0')}`);
    contar(porAno, p.ano);
    porSemana[p.semana] += 1;
    porHora[p.hora] += 1;
    if (p.ano === anoAtual) esteAno += 1;
  }
  const melhorMes = [...porMes].sort(doMaior)[0] || null;
  return {
    total: vistos.length,
    vezesTotal: vistos.reduce((s, f) => s + f.vezes, 0),
    revistos: vistos.filter((f) => f.vezes > 1).length,
    maisRevistos: vistos.filter((f) => f.vezes > 1).sort((a, b) => b.vezes - a.vezes || (b.quando || 0) - (a.quando || 0)).slice(0, 10),
    ultimos: vistos.filter((f) => f.quando).slice(0, 10),
    semData: vistos.filter((f) => !f.quando).length,
    tempoReal,
    desde,
    anoAtual,
    esteAno,
    vistosEsteAno: vistos.filter((f) => f.quando && partes(f.quando, fuso).ano === anoAtual),
    porMes: new Map([...porMes].sort()),
    porAno: new Map([...porAno].sort((a, b) => a[0] - b[0])),
    porSemana,
    porHora,
    melhorMes,
    diaFavorito: porSemana.indexOf(Math.max(...porSemana)),
    horaFavorita: porHora.indexOf(Math.max(...porHora)),
  };
}

// Do "142 min" (ou "2h 22min") do Cinemeta a minutos.
export function minutos(texto) {
  if (!texto) return 0;
  const h = /(\d+)\s*h/i.exec(texto);
  const m = /(\d+)\s*min/i.exec(texto);
  return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0) || (/^\s*(\d+)\s*$/.test(texto) ? +texto : 0);
}

// Detalhes de um filme no Cinemeta, reduzidos ao que as contas usam.
export function resumirMeta(meta) {
  if (!meta) return {};
  const lista = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(/\s*,\s*/) : []).filter(Boolean);
  const ano = parseInt(meta.year || meta.releaseInfo, 10);
  const nota = parseFloat(meta.imdbRating);
  return {
    n: meta.name || undefined,
    a: Number.isFinite(ano) ? ano : undefined,
    g: lista(meta.genres || meta.genre),
    d: lista(meta.director),
    c: lista(meta.cast).slice(0, 6),
    p: lista(meta.country),
    r: Number.isFinite(nota) && nota > 0 ? nota : undefined,
    m: minutos(meta.runtime) || undefined,
  };
}

// Tudo o resto: géneros, décadas, realizadores, atores, países e notas.
// `metas` é { id: resumirMeta(...) } para os filmes que o Cinemeta conhece.
export function resumoCompleto(vistos, metas, opcoes) {
  const base = resumoBase(vistos, opcoes);
  const generos = new Map();
  const decadas = new Map();
  const realizadores = new Map();
  const atores = new Map();
  const paises = new Map();
  const comNota = [];
  const comDuracao = [];
  const comAno = [];
  let minutosVistos = 0;
  let semDuracao = 0;
  for (const f of vistos) {
    const m = metas[f.id] || {};
    f.ano = m.a;
    f.nota = m.r;
    f.generos = m.g || [];
    f.realizadores = m.d || [];
    f.elenco = m.c || [];
    f.paises = m.p || [];
    f.minutos = m.m || Math.round(f.duracao / 60000) || 0;
    if (m.n && /^tt\d+$/.test(f.nome)) f.nome = m.n;
    for (const g of f.generos) contar(generos, g);
    for (const d of f.realizadores) contar(realizadores, d);
    for (const c of f.elenco) contar(atores, c);
    for (const p of f.paises) contar(paises, p);
    if (f.ano) { contar(decadas, Math.floor(f.ano / 10) * 10); comAno.push(f); }
    if (f.nota) comNota.push(f);
    if (f.minutos) { comDuracao.push(f); minutosVistos += f.minutos * f.vezes; } else semDuracao += 1;
  }
  const porNota = [...comNota].sort((a, b) => b.nota - a.nota || a.nome.localeCompare(b.nome, 'pt'));
  const porDuracao = [...comDuracao].sort((a, b) => b.minutos - a.minutos);
  const porAno = [...comAno].sort((a, b) => a.ano - b.ano);
  return {
    ...base,
    generos: [...generos].sort(doMaior),
    decadas: [...decadas].sort((a, b) => a[0] - b[0]),
    realizadores: [...realizadores].sort(doMaior),
    atores: [...atores].sort(doMaior),
    paises: [...paises].sort(doMaior),
    notaMedia: comNota.length ? comNota.reduce((s, f) => s + f.nota, 0) / comNota.length : null,
    melhores: porNota.slice(0, 5),
    piores: porNota.slice(-5).reverse(),
    maisLongo: porDuracao[0] || null,
    maisCurto: porDuracao[porDuracao.length - 1] || null,
    maisAntigo: porAno[0] || null,
    maisNovo: porAno[porAno.length - 1] || null,
    minutosVistos,
    semDuracao,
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

const DIA = 86400000;
const diasNoAno = (ano) => (Date.UTC(ano + 1, 0, 1) - Date.UTC(ano, 0, 1)) / DIA;
// Dia do ano (0 = 1 de janeiro) a partir das partes de uma data.
const diaDoAno = (p) => (Date.UTC(p.ano, p.mes - 1, p.dia) - Date.UTC(p.ano, 0, 1)) / DIA;

// Os perfis de quem vê, do mais marcado para o menos: o primeiro que passa o
// seu limite ganha (pela distância ao limite); senão, "eclético".
const PERFIS = [
  ['noite', (x) => x.noite / 0.5],
  ['fim_de_semana', (x) => x.fimDeSemana / 0.55],
  ['maratona', (x) => Math.max(x.maxDia / 3, x.sequencia / 4)],
  ['classicos', (x) => x.antigos / 0.35],
  ['estreias', (x) => x.recentes / 0.4],
];

// Tudo o que a retrospetiva mostra de um ano. `vistos` tem de vir de
// resumoCompleto (que junta a cada filme os géneros, a nota, a duração…).
// Conta cada filme pela última vez que foi visto (é a data que o Stremio e o
// Nuvio guardam); os filmes marcados em lote, sem data certa, ficam de fora.
export function retrospetiva(vistos, ano, { fuso = 'UTC' } = {}) {
  const doAno = [];
  const doAnterior = [];
  let emLote = 0;
  for (const f of vistos) {
    if (!f.quando) {
      if (f.dataStremio && partes(f.dataStremio, fuso).ano === ano) emLote += 1;
      continue;
    }
    const p = partes(f.quando, fuso);
    if (p.ano === ano) doAno.push({ f, p, d: diaDoAno(p) });
    else if (p.ano === ano - 1) doAnterior.push({ f, p, d: diaDoAno(p) });
  }
  doAno.sort((a, b) => a.f.quando - b.f.quando);

  // Dia a dia: quantos filmes em cada dia, e o acumulado deste ano e do anterior.
  const nDias = diasNoAno(ano);
  const porDia = Array.from({ length: nDias }, () => []);
  for (const x of doAno) porDia[x.d].push(x.f);
  const acumular = (lista, n) => {
    const conta = Array(n).fill(0);
    for (const x of lista) conta[Math.min(x.d, n - 1)] += 1;
    for (let i = 1; i < n; i++) conta[i] += conta[i - 1];
    return conta;
  };
  const acumulado = acumular(doAno, nDias);
  const acumuladoAnterior = acumular(doAnterior, diasNoAno(ano - 1));

  // O dia mais cheio e a maior sequência de dias seguidos com filmes.
  let diaMaisCheio = null;
  porDia.forEach((filmes, d) => {
    if (filmes.length && (!diaMaisCheio || filmes.length > diaMaisCheio.filmes.length)) diaMaisCheio = { dia: d, filmes };
  });
  let sequencia = { dias: 0, inicio: null };
  let corrida = 0;
  for (let d = 0; d < nDias; d++) {
    corrida = porDia[d].length ? corrida + 1 : 0;
    if (corrida > sequencia.dias) sequencia = { dias: corrida, inicio: d - corrida + 1 };
  }

  // Quando: por mês, dia da semana, hora, e a grelha dia da semana × hora.
  const porMes = Array.from({ length: 12 }, () => []);
  const porSemana = Array.from({ length: 7 }, () => []);
  const porHora = Array.from({ length: 24 }, () => []);
  const grelha = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const { f, p } of doAno) {
    porMes[p.mes - 1].push(f);
    porSemana[p.semana].push(f);
    porHora[p.hora].push(f);
    grelha[p.semana][p.hora] += 1;
  }
  const maior = (listas) => listas.reduce((m, l, i) => (l.length > listas[m].length ? i : m), 0);

  // O quê: géneros (e os 5 primeiros mês a mês), realizadores, atores, países.
  const filmes = doAno.map((x) => x.f);
  const agrupar = (campo) => {
    const m = new Map();
    for (const f of filmes) for (const v of f[campo] || []) { if (!m.has(v)) m.set(v, []); m.get(v).push(f); }
    return [...m].map(([nome, lista]) => ({ nome, filmes: lista }))
      .sort((a, b) => b.filmes.length - a.filmes.length || a.nome.localeCompare(b.nome, 'pt'));
  };
  const generos = agrupar('generos');
  const generosPorMes = generos.slice(0, 5).map((g) => ({
    nome: g.nome,
    meses: porMes.map((lista) => lista.filter((f) => f.generos.includes(g.nome)).length),
  }));

  // Quando estrearam, as notas e as durações.
  const comAno = filmes.filter((f) => f.ano).sort((a, b) => a.ano - b.ano);
  const comNota = filmes.filter((f) => f.nota).sort((a, b) => b.nota - a.nota || a.nome.localeCompare(b.nome, 'pt'));
  const comDuracao = filmes.filter((f) => f.minutos).sort((a, b) => b.minutos - a.minutos);
  const minutosVistos = filmes.reduce((s, f) => s + (f.minutos || 0), 0);
  const parte = (n) => (filmes.length ? n / filmes.length : 0);

  // O filme do ano: o mais revisto; sem revistos, o de melhor nota.
  const revistos = filmes.filter((f) => f.vezes > 1).sort((a, b) => b.vezes - a.vezes || (b.nota || 0) - (a.nota || 0));
  const top = [...filmes].sort((a, b) => b.vezes - a.vezes || (b.nota || 0) - (a.nota || 0) || b.quando - a.quando).slice(0, 5);

  const indicadores = {
    noite: parte(filmes.filter((f) => { const h = partes(f.quando, fuso).hora; return h >= 22 || h < 5; }).length),
    fimDeSemana: parte(porSemana[5].length + porSemana[6].length),
    maxDia: diaMaisCheio?.filmes.length || 0,
    sequencia: sequencia.dias,
    antigos: comAno.length ? comAno.filter((f) => f.ano < 1980).length / comAno.length : 0,
    recentes: comAno.length ? comAno.filter((f) => f.ano >= ano - 1).length / comAno.length : 0,
  };
  const pontosPerfil = Object.fromEntries(PERFIS.map(([nome, nota]) => [nome, nota(indicadores)]));
  const pontos = Object.entries(pontosPerfil).filter(([, n]) => n >= 1).sort((a, b) => b[1] - a[1]);

  return {
    ano,
    filmes,
    total: filmes.length,
    anterior: doAnterior.length,
    emLote,
    minutos: minutosVistos,
    diasNoAno: nDias,
    primeiroDia: (new Date(Date.UTC(ano, 0, 1)).getUTCDay() + 6) % 7, // 0 = segunda
    porDia,
    acumulado,
    acumuladoAnterior,
    diaMaisCheio,
    sequencia,
    diasComFilmes: porDia.filter((l) => l.length).length,
    porMes,
    porSemana,
    porHora,
    grelha,
    mesFavorito: filmes.length ? maior(porMes) : null,
    diaFavorito: filmes.length ? maior(porSemana) : null,
    horaFavorita: filmes.length ? maior(porHora) : null,
    generos,
    generosPorMes,
    realizadores: agrupar('realizadores'),
    atores: agrupar('elenco'),
    paises: agrupar('paises'),
    comAno,
    maisAntigo: comAno[0] || null,
    maisNovo: comAno[comAno.length - 1] || null,
    idadeMedia: comAno.length ? comAno.reduce((s, f) => s + (ano - f.ano), 0) / comAno.length : null,
    comNota,
    notaMedia: comNota.length ? comNota.reduce((s, f) => s + f.nota, 0) / comNota.length : null,
    melhor: comNota[0] || null,
    pior: comNota.length > 1 ? comNota[comNota.length - 1] : null,
    maisLongo: comDuracao[0] || null,
    maisCurto: comDuracao.length > 1 ? comDuracao[comDuracao.length - 1] : null,
    filmeDoAno: revistos[0] || comNota[0] || filmes[filmes.length - 1] || null,
    top,
    indicadores,
    pontosPerfil, // 1 = no limite do perfil
    perfil: pontos[0]?.[0] || 'ecletico',
  };
}
