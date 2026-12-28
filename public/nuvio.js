// O Nuvio: entrar na conta, escolher o perfil e ler o histórico de filmes e séries.
//
// As contas do Nuvio vivem num Supabase (api.nuvio.tv). O navegador fala
// diretamente com ele, como faz com o Stremio: a palavra-passe e as chaves de
// sessão do painel nunca passam pelo nosso servidor. A extensão tem uma sessão
// só dela, que o servidor guarda e usa com estas mesmas funções
// (src/sessao-nuvio.js). A chave "publishable" é pública (o próprio Nuvio
// publica-a em /.well-known/nuvio e todas as aplicações a trazem).
//
// O histórico do Nuvio não tem o formato do Stremio, por isso
// bibliotecaDoNuvio() traduz-o para itens como os da biblioteca do Stremio: o
// resto das contas (estatisticas.js) fica igual para as duas contas. Esta
// parte não depende do navegador, para poder ser testada
// (scripts/testar-nuvio.mjs).

import { imdbDoEpisodio, posterDe } from './estatisticas.js';

export const NUVIO = 'https://api.nuvio.tv';
// A página onde se confirma o código de ligação (a mesma que as aplicações do Nuvio usam).
export const PAGINA_LIGAR = 'https://nuvio.tv/link';
const CHAVE_RESERVA = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzgxNTIxMzQ2LCJleHAiOjE5MzkyMDEzNDZ9.tmQaj682pwzehpqlgCDMnySOqiUvpgRbrE43T4VJpDI';

// O Nuvio dá um filme por visto aos 90 % (WatchingPolicies.kt na aplicação).
const VISTO_A = 0.9;
// O servidor não devolve mais de 1000 linhas de cada vez; a aplicação pede 900.
const PAGINA_VISTOS = 900;
const PAGINA_BIBLIOTECA = 500;

// ——— Falar com o servidor ———

let chaveSabida = null;
// A chave publicada pelo Nuvio; se a descoberta falhar, a que está aqui. Guarda-se a chave, e
// não o pedido: no servidor, ninguém pode ficar à espera de um pedido feito por outra pessoa.
async function chavePublica() {
  if (chaveSabida) return chaveSabida;
  try {
    const r = await fetch(`${NUVIO}/.well-known/nuvio`);
    const j = r.ok ? await r.json() : null;
    if (j?.service === 'nuvio' && j.publishable_key) chaveSabida = j.publishable_key;
  } catch { /* sem Internet, ou sem esse ficheiro */ }
  return chaveSabida || CHAVE_RESERVA;
}

// Os erros que vêm do Nuvio (e não da ligação à Internet) levam doNuvio, o estado HTTP e o código.
async function pedido(caminho, { corpo, token } = {}) {
  const apikey = await chavePublica();
  const r = await fetch(NUVIO + caminho, {
    method: 'POST',
    headers: { apikey, Authorization: `Bearer ${token || apikey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo ?? {}),
  });
  const texto = await r.text();
  let j = null;
  try { j = texto ? JSON.parse(texto) : null; } catch { /* resposta vazia ou sem JSON */ }
  if (!r.ok) {
    const e = new Error(j?.message || j?.msg || j?.error_description || j?.error || `HTTP ${r.status}`);
    e.doNuvio = true;
    e.estado = r.status;
    e.codigo = j?.error_code || j?.error || null;
    throw e;
  }
  return j;
}

const rpc = (nome, parametros, token) => pedido(`/rest/v1/rpc/${nome}`, { corpo: parametros, token });

// ——— Sessão ———

// { acesso, renovar, expira }: a chave de acesso dura pouco (2 h); a de renovar
// troca-se por um par novo (e deixa de servir).
const sessaoDe = (j) => {
  if (!j?.access_token || !j?.refresh_token) throw Object.assign(new Error('sem sessão'), { doNuvio: true });
  return { acesso: j.access_token, renovar: j.refresh_token, expira: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
};

export async function entrarComSenha(email, password) {
  return sessaoDe(await pedido('/auth/v1/token?grant_type=password', { corpo: { email, password } }));
}

// Se o Nuvio recusar a chave, por a sessão ter terminado, o erro leva sessaoAcabou. As outras
// falhas (sem Internet, o Nuvio em baixo, pedidos a mais) passam, e a chave continua a servir.
export async function renovarSessao(renovar) {
  try {
    return sessaoDe(await pedido('/auth/v1/token?grant_type=refresh_token', { corpo: { refresh_token: renovar } }));
  } catch (e) {
    throw Object.assign(e, { sessaoAcabou: (e.estado === 400 || e.estado === 403) && !!e.codigo });
  }
}

// Um pedido ao Nuvio com uma sessão, que se renova sozinha: quando a chave de acesso está a
// acabar, ou quando o Nuvio já não a aceita. guardar() é chamado sempre que as chaves mudam.
const renovacoes = new WeakMap(); // sessão → a renovação a decorrer, para não se pedir duas vezes
async function acessoDe(sessao, guardar, forcar = false) {
  if (forcar || Date.now() > sessao.expira - 60 * 1000) {
    if (!renovacoes.has(sessao)) {
      renovacoes.set(sessao, renovarSessao(sessao.renovar)
        .then((nova) => guardar(Object.assign(sessao, nova)))
        .finally(() => renovacoes.delete(sessao)));
    }
    await renovacoes.get(sessao);
  }
  return sessao.acesso;
}
export async function comSessao(sessao, guardar, fazer) {
  try {
    return await fazer(await acessoDe(sessao, guardar));
  } catch (e) {
    if (e.estado !== 401 || e.sessaoAcabou) throw e;
    return fazer(await acessoDe(sessao, guardar, true));
  }
}

// Termina a sessão no servidor (a chave de renovar deixa de servir).
export async function terminarSessao(acesso) {
  await pedido('/auth/v1/logout?scope=local', { token: acesso });
}

// Ligar com um código de 6 letras, confirmado em nuvio.tv/link, como numa TV.
// Devolve o código a mostrar, o link para o confirmar e o que é preciso para
// perguntar pelo estado.
export async function pedirCodigo(nomeAparelho) {
  const nonce = crypto.randomUUID();
  const linhas = await rpc('start_device_login_session', {
    p_device_nonce: nonce, p_redirect_base_url: PAGINA_LIGAR, p_device_name: nomeAparelho, p_device_type: 'web',
  });
  const r = Array.isArray(linhas) ? linhas[0] : linhas;
  if (!r?.device_code || !r?.user_code) throw Object.assign(new Error('sem código'), { doNuvio: true });
  const letras = String(r.user_code).toUpperCase();
  return {
    codigo: letras.length === 6 ? `${letras.slice(0, 3)}-${letras.slice(3)}` : letras,
    link: r.verification_uri_complete || `${PAGINA_LIGAR}?code=${encodeURIComponent(letras)}`,
    intervalo: Math.min(10, Math.max(2, Number(r.poll_interval_seconds) || 3)) * 1000,
    aparelho: r.device_code,
    nonce,
  };
}

// "pending", "approved", "expired"…
export async function estadoDoCodigo({ aparelho, nonce }) {
  const linhas = await rpc('poll_tv_login_session', { p_code: aparelho, p_device_nonce: nonce });
  return String((Array.isArray(linhas) ? linhas[0] : linhas)?.status || '').toLowerCase();
}

// Depois de confirmado, o código troca-se (uma só vez) por uma sessão.
export async function sessaoDoCodigo({ aparelho, nonce }) {
  return sessaoDe(await pedido('/functions/v1/tv-logins-exchange', { corpo: { code: aparelho, device_nonce: nonce } }));
}

// ——— Perfis ———

// Uma conta do Nuvio tem um ou mais perfis, cada um com o seu histórico.
export async function perfis(acesso) {
  const linhas = await rpc('sync_pull_profiles', {}, acesso);
  return (Array.isArray(linhas) ? linhas : [])
    .map((p) => ({ id: p.profile_index, nome: String(p.name || '').trim(), cor: p.avatar_color_hex || null, pin: !!p.pin_enabled }))
    .filter((p) => Number.isInteger(p.id))
    .sort((a, b) => a.id - b.id);
}

// Os perfis com PIN só se abrem com ele. Devolve { certo, esperar } (segundos).
export async function confirmarPin(acesso, perfil, pin) {
  const linhas = await rpc('verify_profile_pin', { p_profile_id: perfil, p_pin: pin }, acesso);
  const r = Array.isArray(linhas) ? linhas[0] : linhas;
  return { certo: !!r?.unlocked, esperar: Number(r?.retry_after_seconds) || 0 };
}

// ——— Histórico ———

async function todasAsPaginas(pedirPagina, tamanho) {
  const tudo = [];
  for (let pagina = 0; ; pagina++) {
    const linhas = await pedirPagina(pagina);
    if (!Array.isArray(linhas)) break;
    tudo.push(...linhas);
    if (linhas.length < tamanho) break;
  }
  return tudo;
}

// Os vistos, o progresso (o servidor devolve os 1000 mais recentes, que chegam
// para os filmes a meio e para as durações) e a biblioteca (nomes e capas).
export async function historico(acesso, perfil) {
  await chavePublica(); // antes dos três pedidos, para não a irem buscar todos
  const [vistos, progresso, biblioteca] = await Promise.all([
    todasAsPaginas((p) => rpc('sync_pull_watched_items', { p_profile_id: perfil, p_page: p + 1, p_page_size: PAGINA_VISTOS }, acesso), PAGINA_VISTOS),
    rpc('sync_pull_watch_progress', { p_profile_id: perfil }, acesso),
    todasAsPaginas((p) => rpc('sync_pull_library', { p_profile_id: perfil, p_limit: PAGINA_BIBLIOTECA, p_offset: p * PAGINA_BIBLIOTECA }, acesso), PAGINA_BIBLIOTECA),
  ]);
  return { vistos, progresso: Array.isArray(progresso) ? progresso : [], biblioteca };
}

// ——— Do Nuvio ao formato do Stremio ———

// O que o painel e a extensão usam do histórico (as três partes explicam-se mais abaixo).
export const lerHistorico = (h) => ({ filmes: bibliotecaDoNuvio(h), series: seriesDoNuvio(h), emCurso: emCursoDoNuvio(h) });

const eFilme = (tipo) => ['movie', 'film'].includes(String(tipo || '').trim().toLowerCase());
const semEpisodio = (x) => x.season == null && x.episode == null;

// O Nuvio guarda milissegundos. Registos antigos vêm como 20240315213000
// (aaaammddhhmmss, em UTC), e há clientes que mandam segundos.
export function instanteNuvio(valor) {
  const n = Math.trunc(Number(valor));
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 19000101000000 && n <= 29991231235959) {
    const s = String(n);
    const [a, m, d, h, mi, se] = [s.slice(0, 4), s.slice(4, 6), s.slice(6, 8), s.slice(8, 10), s.slice(10, 12), s.slice(12, 14)].map(Number);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && h <= 23 && mi <= 59 && se <= 59) return Date.UTC(a, m - 1, d, h, mi, se);
  }
  return n < 1e11 ? n * 1000 : n;
}

const iso = (ms) => (ms ? new Date(ms).toISOString() : null);

// Os títulos dos catálogos do TMDB têm os ids dele, mas o vídeo que esteve a dar
// (video_id, no progresso) tem o do IMDb: { "tmdb:603" → "tt0133093" }.
function idsDoImdb(progresso) {
  const ids = new Map();
  for (const p of progresso) {
    if (!/^(tmdb|tvdb):/.test(p?.content_id || '')) continue;
    const video = String(p.video_id || '');
    const imdb = eFilme(p.content_type) ? /^tt\d+$/.exec(video)?.[0] : imdbDoEpisodio(video);
    if (imdb) ids.set(p.content_id, imdb);
  }
  return ids;
}

// Itens com a forma dos da biblioteca do Stremio (o que lerBiblioteca lê):
// - um filme visto conta 1 vez, na data em que o Nuvio o deu por visto (a
//   última, se o viste outra vez). O Nuvio não guarda quantas vezes nem o tempo
//   a dar, por isso overallTimeWatched fica a null;
// - um filme com progresso abaixo dos 90 % e não visto fica "a meio".
export function bibliotecaDoNuvio({ vistos = [], progresso = [], biblioteca = [] } = {}) {
  const imdb = idsDoImdb(progresso);
  const naBiblioteca = new Map();
  for (const b of biblioteca) if (b?.content_id && eFilme(b.content_type)) naBiblioteca.set(b.content_id, b);

  const ultimoProgresso = new Map();
  for (const p of progresso) {
    if (!p?.content_id || !eFilme(p.content_type) || !semEpisodio(p)) continue;
    const antes = ultimoProgresso.get(p.content_id);
    if (!antes || (instanteNuvio(p.last_watched) || 0) > (instanteNuvio(antes.last_watched) || 0)) ultimoProgresso.set(p.content_id, p);
  }

  const base = (id, nome) => {
    const b = naBiblioteca.get(id);
    return {
      _id: id,
      type: 'movie',
      name: String(nome || b?.name || '').trim() || id,
      poster: b?.poster || undefined,
      _ctime: iso(instanteNuvio(b?.added_at)),
      removed: !b,
      temp: false,
      behaviorHints: { defaultVideoId: imdb.get(id) || null },
    };
  };

  const itens = new Map();
  for (const v of vistos) {
    if (!v?.content_id || !eFilme(v.content_type) || !semEpisodio(v)) continue;
    const quando = instanteNuvio(v.watched_at);
    const antes = itens.get(v.content_id);
    if (antes && (Date.parse(antes.state.lastWatched) || 0) >= (quando || 0)) continue;
    const p = ultimoProgresso.get(v.content_id);
    itens.set(v.content_id, {
      ...base(v.content_id, v.title),
      state: { timesWatched: 1, lastWatched: iso(quando), duration: Number(p?.duration) || 0, overallTimeWatched: null, timeOffset: 0 },
    });
  }

  for (const [id, p] of ultimoProgresso) {
    if (itens.has(id)) continue;
    const posicao = Number(p.position) || 0;
    const duracao = Number(p.duration) || 0;
    if (posicao <= 0 || (duracao > 0 && posicao / duracao >= VISTO_A)) continue;
    itens.set(id, {
      ...base(id, null),
      removed: false,
      state: { timesWatched: 0, lastWatched: iso(instanteNuvio(p.last_watched)), duration: duracao, overallTimeWatched: null, timeOffset: posicao },
    });
  }

  return [...itens.values()];
}

// As séries, com a data de cada episódio visto (o que lerSeriesComDatas lê). Um
// episódio visto outra vez conta uma vez, com a data mais recente. Os registos
// da série inteira (sem episódio) não dizem quantos episódios são: ficam de fora.
export function seriesDoNuvio({ vistos = [], progresso = [], biblioteca = [] } = {}) {
  const imdb = idsDoImdb(progresso);
  const naBiblioteca = new Map(biblioteca.filter((b) => b?.content_id).map((b) => [b.content_id, b]));
  const series = new Map();
  for (const v of vistos) {
    if (!v?.content_id || eFilme(v.content_type) || v.season == null || v.episode == null) continue;
    const b = naBiblioteca.get(v.content_id);
    const id = imdb.get(v.content_id) || v.content_id;
    if (!series.has(id)) {
      series.set(id, {
        id, idApp: id === v.content_id ? undefined : v.content_id, nome: String(b?.name || v.title || '').trim(), poster: b?.poster || null,
        adicionado: instanteNuvio(b?.added_at), duracao: 0, episodios: new Map(),
      });
    }
    const { episodios } = series.get(id);
    const chave = `${v.season}:${v.episode}`;
    const quando = instanteNuvio(v.watched_at);
    if (!episodios.has(chave) || (quando || 0) > (episodios.get(chave) || 0)) episodios.set(chave, quando);
  }
  for (const p of progresso) {
    const s = series.get(imdb.get(p?.content_id) || p?.content_id);
    if (s && !semEpisodio(p)) s.duracao = Math.max(s.duracao, Number(p.duration) || 0);
  }
  return [...series.values()].map(({ episodios, ...s }) => ({ ...s, datas: [...episodios.values()] }));
}

// Onde se vai em cada série (o que seriesAMeio lê, com a forma de lerEmCurso). O Nuvio não o
// guarda: em "Continuar a ver" mostra o episódio que ficou a meio ou, se não há nenhum, o
// seguinte ao mais adiantado dos vistos. Um episódio a meio de antes de se ver outro até ao
// fim já não conta.
export function emCursoDoNuvio({ vistos = [], progresso = [], biblioteca = [] } = {}) {
  const imdb = idsDoImdb(progresso);
  const naBiblioteca = new Map(biblioteca.filter((b) => b?.content_id).map((b) => [b.content_id, b]));
  const series = new Map();
  const daSerie = (x) => {
    const id = imdb.get(x.content_id) || x.content_id;
    if (!series.has(id)) series.set(id, { id, vistos: new Set(), ultimo: null, visto: 0, aMeio: null });
    const s = series.get(id);
    const b = naBiblioteca.get(x.content_id);
    s.idApp ??= id === x.content_id ? undefined : x.content_id;
    s.nome ||= String(b?.name || x.title || '').trim();
    s.poster ||= b?.poster || null;
    return s;
  };
  const eEpisodio = (x) => x?.content_id && !eFilme(x.content_type) && x.season != null && x.episode != null;
  for (const v of vistos) {
    if (!eEpisodio(v)) continue;
    const s = daSerie(v);
    const [t, e] = [Number(v.season), Number(v.episode)];
    s.vistos.add(`${t}:${e}`);
    s.visto = Math.max(s.visto, instanteNuvio(v.watched_at) || 0);
    if (t > 0 && (!s.ultimo || (t - s.ultimo.t || e - s.ultimo.e) > 0)) s.ultimo = { t, e };
  }
  for (const p of progresso) {
    const [posicao, duracao] = [Number(p?.position) || 0, Number(p?.duration) || 0];
    if (!eEpisodio(p) || posicao <= 0 || (duracao > 0 && posicao / duracao >= VISTO_A)) continue;
    const s = daSerie(p);
    const quando = instanteNuvio(p.last_watched) || 0;
    if (s.aMeio && s.aMeio.quando >= quando) continue;
    s.aMeio = { quando, t: Number(p.season), e: Number(p.episode), fracao: duracao > 0 ? posicao / duracao : 0 };
  }
  return [...series.values()].map(({ vistos: jaVistos, visto, aMeio, ...s }) => {
    const conta = aMeio && aMeio.quando >= visto && !jaVistos.has(`${aMeio.t}:${aMeio.e}`);
    return {
      ...s, tipo: 'series', nome: s.nome || s.id, poster: s.poster || (s.id.startsWith('tt') ? posterDe(s.id) : null),
      quando: Math.max(visto, aMeio?.quando || 0) || null,
      atual: conta ? { t: aMeio.t, e: aMeio.e, fracao: aMeio.fracao } : null,
      parada: false,
    };
  }).filter((s) => s.atual || s.ultimo);
}
