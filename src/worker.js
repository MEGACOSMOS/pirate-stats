// A extensão para o Stremio e para o Nuvio (e o servidor do painel).
//
// As aplicações não dizem às extensões quem é o utilizador, por isso é o link de
// instalação que o diz, cifrado com o SEGREDO deste Worker. No Stremio leva a
// chave da sessão, o fuso horário e a língua escolhida no painel: quem visse o
// link não ficava com acesso à conta, só às estatísticas. No Nuvio, que troca de
// chave cada vez que ela é usada, leva o segredo que abre a sessão guardada em
// sessao-nuvio.js.
//
//   /manifest.json                       extensão por configurar
//   /<cfg>/manifest.json                 extensão de uma pessoa
//   /<cfg>/catalog/movie/<id>[/<extra>].json
//   /<cfg>/meta/movie/mvest:<cartão>.json
//   /<cfg>/biblioteca.json               filmes e séries da biblioteca, para o painel
//   /<cfg>/configure                     o painel (botão "Configurar" da extensão)
//   /api/ligar                           cria o <cfg> (a partir de uma sessão ou de outro <cfg>)
//   /api/desligar                        apaga a sessão guardada de uma extensão do Nuvio
//   /cartao.png (e /cartao.svg)          capa dos cartões de estatísticas
//   /capa/<id do IMDb>                   capa de um filme, para a imagem da retrospetiva
//
// Os <cfg> do Nuvio começam por "nuvio-", para o painel saber de que conta são.
// <cfg> = "demo" (ou "demo-en", "demo-fr"…) usa a biblioteca de exemplo em src/demo.json.

import DEMO from './demo.json';
import { lerBiblioteca, lerSeries, lerSeriesComDatas, resumoSeries, acertarVezes, acertarEpisodios, resumirMeta, resumoBase, maisAntigo, maisRecente, partes as partesData, horasDe, fundoDe } from '../public/estatisticas.js';
import { textos, textosDoNuvio, linguaDe, codigoLingua, LINGUAS } from '../public/textos.js';
import { svgCartao } from './cartao.js';
import { chaveDe, cifrar, decifrar } from './cifra.js';
import { naSessao, segredoNovo } from './sessao-nuvio.js';
import { Resvg, initWasm } from '@resvg/resvg-wasm';
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm';
import inter400 from './fontes/inter-400.ttf';
import inter600 from './fontes/inter-600.ttf';
import inter800 from './fontes/inter-800.ttf';
// Letras de outras línguas latinas (polaco, turco…): ą ł ś ğ ş ı İ …
import interExt400 from './fontes/inter-ext-400.ttf';
import interExt600 from './fontes/inter-ext-600.ttf';
import interExt800 from './fontes/inter-ext-800.ttf';

export { SessaoNuvio } from './sessao-nuvio.js';

const VERSAO = '1.12.0';
const PREFIXO = 'mvest:';
const CINEMETA = 'https://v3-cinemeta.strem.io/meta/';
// Pedidos ao Cinemeta por pedido à extensão (o Cloudflare deixa 50 no total).
const MAX_FILMES = 30;
const MAX_SERIES = 10; // com todos os episódios, são muito maiores
const DO_NUVIO = 'nuvio-';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const json = (dados, { estado = 200, cache = 0 } = {}) => new Response(JSON.stringify(dados), {
  status: estado,
  headers: {
    ...CORS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cache ? `public, max-age=${cache}` : 'no-store',
  },
});

class SessaoInvalida extends Error {}

export default {
  async fetch(pedido, env, contexto) {
    if (pedido.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(pedido.url);
    const partes = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    try {
      return await encaminhar(pedido, env, url, partes, contexto);
    } catch (erro) {
      if (erro instanceof SessaoInvalida) return json({ erro: 'sessao' }, { estado: 401 });
      console.error(erro);
      return json({ erro: 'interno' }, { estado: 500 });
    }
  },
};

// A língua do manifesto por configurar. Sem língua conhecida no pedido (é o
// caso do catálogo central do Stremio, que o mostra a toda a gente), inglês.
const linguaDoPedido = (pedido) => {
  const pedidas = (pedido.headers.get('Accept-Language') || '').split(',').map((x) => codigoLingua(x.split(';')[0]));
  return pedidas.find(Boolean) || 'en';
};

async function encaminhar(pedido, env, url, partes, contexto) {
  const origem = url.origin;
  if (partes[0] === 'manifest.json') return json(manifesto(origem, null, textos(linguaDoPedido(pedido))));
  if (partes[0] === 'cartao.svg') return cartaoSvg(url.searchParams);
  if (partes[0] === 'cartao.png') return cartaoPng(pedido, url, contexto);
  if (partes[0] === 'capa' && /^tt\d+$/.test(partes[1] || '')) return capaFilme(pedido, partes[1], contexto);
  if (partes[0] === 'configure') return painel(env, origem);
  if (partes[0] === 'api' && pedido.method === 'POST') {
    const corpo = await pedido.json().catch(() => null) || {};
    if (partes[1] === 'ligar') return ligar(env, corpo);
    if (partes[1] === 'desligar') return desligar(env, corpo);
  }

  if (partes.length < 2) return new Response('Não encontrado', { status: 404, headers: CORS });
  const [cfgTexto, recurso] = partes;
  const cfg = await lerCfg(env, cfgTexto);
  if (!cfg) return json({ erro: 'link' }, { estado: 404 });
  if (recurso === 'configure') return painel(env, origem);
  const base = `${origem}/${encodeURIComponent(cfgTexto)}`;
  // A língua do link, ou a que está guardada com a sessão (no Nuvio muda-se sem mudar o link).
  const frases = (lingua) => (cfg.n ? textosDoNuvio(textos(lingua || cfg.l || 'pt')) : textos(cfg.l || 'pt'));

  if (recurso === 'manifest.json') {
    if (!cfg.n) return json(manifesto(origem, cfg, frases()), { cache: 3600 });
    const definicoes = await naSessao(env, cfg.n, 'definicoes');
    return json(manifesto(origem, cfg, frases(definicoes?.lingua)), { cache: 300 });
  }

  let conta;
  try {
    conta = await lerConta(env, cfg);
  } catch (erro) {
    if (!(erro instanceof SessaoInvalida)) throw erro;
    const cartao = cartaoSessao(origem, frases(), !!cfg.n);
    if (recurso === 'catalog') return json({ metas: [cartao], cacheMaxAge: 60 });
    if (recurso === 'meta') return json({ meta: cartao });
    throw erro;
  }

  if (recurso === 'biblioteca.json') return json(conta.paraOPainel);

  const t = frases(conta.lingua);
  const { vistos } = lerBiblioteca(conta.itens);
  const fuso = conta.fuso || 'Europe/Lisbon';
  const osCartoes = async () => {
    const series = await conta.series();
    await confirmarNoCinemeta(vistos, series);
    return cartoes(vistos, series, fuso, origem, base, t, !!cfg.n);
  };

  if (recurso === 'catalog') {
    const [, , tipo, id, extraTexto] = partes;
    if (tipo !== 'movie') return json({ metas: [] });
    const extra = Object.fromEntries(new URLSearchParams((extraTexto || '').replace(/\.json$/, '')));
    const catId = id.replace(/\.json$/, '');
    if (catId === 'mv-estatisticas') {
      return json({ metas: (await osCartoes()).map(previa), cacheMaxAge: 300 });
    }
    if (catId === 'mv-vistos') {
      await confirmarNoCinemeta(vistos);
      const lista = ordenar(vistos, extra.genre, t);
      const salto = Math.max(0, parseInt(extra.skip, 10) || 0);
      return json({
        metas: lista.slice(salto, salto + 100).map((f) => ({
          id: f.idApp || f.id, type: 'movie', name: f.nome, poster: f.poster, posterShape: 'poster',
        })),
        cacheMaxAge: 300,
      });
    }
    return json({ metas: [] });
  }

  if (recurso === 'meta') {
    const id = (partes[3] || '').replace(/\.json$/, '');
    const cartao = (await osCartoes()).find((c) => c.id === id);
    return cartao ? json({ meta: cartao, cacheMaxAge: 300 }) : json({ meta: null }, { estado: 404 });
  }

  return new Response('Não encontrado', { status: 404, headers: CORS });
}

// ——— Ligar uma conta à extensão ———

// Cria um link: com a chave do Stremio, com uma sessão do Nuvio feita só para a extensão, ou
// a partir de um link que já existe, para lhe mudar a língua (que no Nuvio fica o mesmo).
async function ligar(env, { authKey, nuvio, cfg: outro, fuso, lingua }) {
  const texto = (x, tamanho) => typeof x === 'string' && x !== '' && x.length <= tamanho;
  const antigo = typeof outro === 'string' ? await lerCfg(env, outro) : null;
  const f = texto(fuso, 64) ? fuso : antigo?.f;
  const l = Object.hasOwn(LINGUAS, lingua) ? lingua : null;
  if (antigo?.n) {
    if (!await naSessao(env, antigo.n, 'mudar', { fuso: f, lingua: l })) throw new SessaoInvalida('Nuvio');
    return json({ cfg: outro });
  }
  if (nuvio) {
    const { acesso, renovar, expira, perfil } = nuvio;
    if (!texto(acesso, 8192) || !texto(renovar, 8192) || !Number.isInteger(perfil)) return json({ erro: 'pedido' }, { estado: 400 });
    const n = segredoNovo();
    // O relógio do navegador pode estar adiantado; a chave de acesso do Nuvio dura no máximo 2 horas.
    const sessao = { acesso, renovar, expira: Math.min(Number(expira) || 0, Date.now() + 2 * 3600 * 1000) };
    if (!await naSessao(env, n, 'criar', { sessao, perfil, fuso: f, lingua: l })) throw new SessaoInvalida('Nuvio');
    return json({ cfg: DO_NUVIO + await cifrar(await chave(env), { n, l }) });
  }
  const chaveSessao = texto(authKey, 8192) ? authKey : antigo?.k;
  if (!chaveSessao) return json({ erro: 'pedido' }, { estado: 400 });
  await biblioteca(chaveSessao); // confirma que a sessão é válida antes de dar um link
  return json({ cfg: await cifrar(await chave(env), { k: chaveSessao, f, l: l || antigo?.l }) });
}

async function desligar(env, { cfg: texto }) {
  const cfg = typeof texto === 'string' ? await lerCfg(env, texto) : null;
  if (!cfg?.n) return json({ erro: 'link' }, { estado: 404 });
  await naSessao(env, cfg.n, 'desligar');
  return json({ desligada: true });
}

// O histórico da conta de um link: os itens (com a forma dos do Stremio) e as séries já
// lidas, para os cartões, e o que o painel recebe quando é aberto a partir da extensão.
async function lerConta(env, cfg) {
  if (cfg.n) {
    const h = await naSessao(env, cfg.n, 'historico');
    if (!h) throw new SessaoInvalida('Nuvio');
    const { filmes, series, emCurso, fuso, lingua } = h;
    return { itens: filmes, series: () => lerSeriesComDatas(series), fuso, lingua, paraOPainel: { filmes, series, emCurso, lingua } };
  }
  const itens = cfg.demo ? DEMO : await biblioteca(cfg.k);
  return {
    itens, series: () => lerSeries(itens), fuso: cfg.f, lingua: cfg.l,
    paraOPainel: { itens: itens.filter((i) => i && ['movie', 'series', 'anime'].includes(i.type)), demo: !!cfg.demo, lingua: cfg.l || null },
  };
}

// ——— O que a aplicação recebe ———

function manifesto(origem, cfg, t) {
  const m = {
    // Com o mesmo id, o Nuvio só mostrava as filas de uma delas a quem lá tivesse as duas.
    id: cfg?.n ? 'community.estatisticas.filmes.nuvio' : 'community.estatisticas.filmes',
    version: VERSAO,
    name: t.ext_nome,
    description: t.ext_descricao,
    logo: `${origem}/logo.png`,
    background: `${origem}/fundo.jpg`,
    types: ['movie'],
    resources: ['catalog', { name: 'meta', types: ['movie'], idPrefixes: [PREFIXO] }],
    idPrefixes: [PREFIXO],
    catalogs: [],
    behaviorHints: { configurable: true, configurationRequired: !cfg },
  };
  if (!cfg?.n) {
    // Prova de que a extensão é nossa, para o catálogo stremio-addons.net (é pública por natureza).
    m.stremioAddonsConfig = {
      issuer: 'https://stremio-addons.net',
      signature: 'eyJhbGciOiJkaXIiLCJlbmMiOiJBMTI4Q0JDLUhTMjU2In0..c0x2U26oGjVnLs_3Ny1nAA.xQs5lxW39N-yaVnwXztEzf-YW88dT3xKOK2npODairk2L5N5X3ow6wvOc3wGKfXZbBaWouDFVqE5dfuCdAVtYBdYdIMhV6ne7WyGw-qg7plN-sgLhmD6ebhXUc3RcdVR.iN4eFKY5xV4z_R83LJlL_A',
    };
  }
  if (cfg) {
    m.catalogs = [
      { type: 'movie', id: 'mv-estatisticas', name: t.cat_estatisticas },
      {
        type: 'movie', id: 'mv-vistos', name: t.cat_vistos,
        // O Nuvio não diz quantas vezes se viu cada filme: lá não há "Mais revistos".
        extra: [{ name: 'genre', options: cfg.n ? t.ordens.filter((_, i) => i !== MAIS_REVISTOS) : t.ordens, isRequired: false }, { name: 'skip', isRequired: false }],
        extraSupported: ['genre', 'skip'],
      },
    ];
    if (cfg.demo) m.name += t.ext_exemplo;
  }
  return m;
}

// A aplicação devolve o texto da opção escolhida em "Descobrir".
const MAIS_REVISTOS = 2;
function ordenar(vistos, ordem, t) {
  const lista = [...vistos];
  const qual = t.ordens.indexOf(ordem);
  if (qual === 1) return lista.sort(maisAntigo);
  if (qual === MAIS_REVISTOS) return lista.sort((a, b) => b.vezes - a.vezes || maisRecente(a, b));
  if (qual === 3) return lista.sort((a, b) => a.nome.localeCompare(b.nome, t.local));
  return lista; // já vêm do mais recente para o mais antigo
}

const previa = ({ id, type, name, poster, posterShape, description }) => ({ id, type, name, poster, posterShape, description });

const linhas = (itens) => itens.map((x) => `• ${x}`).join('\n');
const barra = (n, max) => '█'.repeat(Math.max(n ? 1 : 0, Math.round((n / (max || 1)) * 12)));
const maiuscula = (x) => x.charAt(0).toUpperCase() + x.slice(1);

// O Nuvio não mostra os links da página de um título: o texto acaba com o endereço do painel,
// em vez da frase sobre o link.
const comEndereco = (texto, origem) => `${texto.split('\n\n')[0]}\n\n${new URL(origem).host}`;

// Os "filmes" falsos que aparecem na fila "As minhas estatísticas".
function cartoes(vistos, series, fuso, origem, base, t, noNuvio) {
  const r = resumoBase(vistos, { fuso });
  const rs = resumoSeries(series);
  const painelUrl = `${base}/configure`;
  const fundo = r.ultimos[0]?.id?.startsWith('tt') ? fundoDe(r.ultimos[0].id) : `${origem}/fundo.jpg`;
  const data = (ms) => t.dataLonga(ms, fuso);
  const lista = [];
  const cartao = (chave, rotulo, valor, sub, nome, descricao) => {
    const capa = new URL(`${origem}/cartao.png`);
    capa.search = new URLSearchParams({ r: rotulo, v: valor, s: sub, c: String(lista.length), m: t.marca_cartao }).toString();
    lista.push({
      id: PREFIXO + chave, type: 'movie', name: nome, poster: capa.toString(), posterShape: 'poster',
      background: fundo, description: descricao, releaseInfo: rotulo,
      links: [{ name: t.link_painel, category: t.link_categoria, url: painelUrl }],
      behaviorHints: { defaultVideoId: null },
    });
  };

  if (!r.total && !rs.episodios) {
    const [rotulo, sub, nome, desc] = t.c_vazio;
    cartao('vazio', rotulo, '0', sub, nome, desc);
    return lista;
  }
  const cartaoPainel = () => {
    const [rotulo, valor, sub, nome, desc] = t.c_painel;
    cartao('painel', rotulo, valor, sub, nome, noNuvio ? comEndereco(desc, origem) : desc);
  };
  const cartaoEpisodios = () => {
    if (!rs.episodios) return;
    cartao('episodios', t.c_ep_rotulo, t.numero(rs.episodios), t.series(rs.total),
      `${t.episodios(rs.episodios)} · ${t.series(rs.total)}`,
      `${t.c_ep_desc}\n${linhas(rs.lista.slice(0, 25).map((s) => `${s.nome} — ${t.episodios(s.episodios)}`))}`);
  };
  if (!r.total) { // só séries
    cartaoEpisodios();
    cartaoPainel();
    return lista;
  }

  const inicio = r.desde ? partesData(r.desde, fuso) : null;
  cartao('total', t.c_total_rotulo, t.numero(r.total),
    inicio ? t.c_total_desde(t.mesesCurtos[inicio.mes - 1], inicio.ano) : t.c_total_sem_data,
    t.c_total_nome(t.filmes(r.total)),
    t.c_total_desc(t.filmes(r.total), r.desde ? data(r.desde) : null)
    + (r.revistos ? t.c_total_revistos(r.revistos, t.numero(r.vezesTotal)) : '')
    + `\n\n${t.c_total_painel}`);
  cartaoEpisodios();

  const horas = horasDe(r.tempoReal);
  if (horas > 0) {
    const dias = r.tempoReal / 864e5;
    cartao('horas', t.c_horas_rotulo, `${t.numero(horas)} h`,
      dias >= 1 ? t.c_horas_dias(t.numero(dias), Math.round(dias) === 1) : t.c_horas_sub,
      t.c_horas_nome(t.numero(horas)),
      `${t.c_horas_desc(t.numero(horas), dias >= 1 ? t.numero(dias) : null)}\n\n${t.c_horas_nota}`);
  }

  cartao('ano', t.t_ano(r.anoAtual), t.numero(r.esteAno), t.c_ano_sub(r.esteAno),
    t.c_ano_nome(t.filmes(r.esteAno), r.anoAtual),
    r.esteAno
      ? `${t.c_ano_desc(t.filmes(r.esteAno))}\n${linhas(r.vistosEsteAno.slice(0, 25).map((f) => f.nome))}${r.esteAno > 25 ? `\n${t.c_ano_mais(r.esteAno - 25)}` : ''}`
      : t.c_ano_nenhum(r.anoAtual));

  const semData = r.semData ? `\n\n${t.c_sem_data(t.filmes(r.semData), r.semData)}` : '';
  const ultimo = r.ultimos[0];
  if (ultimo) {
    cartao('ultimo', t.c_ultimo_rotulo, ultimo.nome, ultimo.quando ? data(ultimo.quando) : '',
      t.c_ultimo_nome(ultimo.nome),
      `${t.c_ultimo_desc}\n${linhas(r.ultimos.map((f) => `${f.nome}${f.quando ? ` — ${data(f.quando)}` : ''}`))}`);
  }

  if (r.maisRevistos.length) {
    const top = r.maisRevistos[0];
    cartao('revisto', t.c_revisto_rotulo, top.nome, t.visto_vezes(t.vezes(top.vezes)),
      t.c_revisto_nome(top.nome),
      `${t.c_revisto_desc}\n${linhas(r.maisRevistos.map((f) => `${f.nome} — ${t.vezes(f.vezes)}`))}`);
  }

  if (r.ultimos.length) {
    const maxDia = Math.max(...r.porSemana);
    const dia = maiuscula(t.dias[r.diaFavorito]);
    cartao('dia', t.c_dia_rotulo, dia, t.filmes(maxDia), t.c_dia_nome(t.dias[r.diaFavorito]),
      `${t.c_dia_desc(t.noDia(r.diaFavorito))}\n${linhas(t.dias.map((d, i) => `${d}: ${barra(r.porSemana[i], maxDia)} ${r.porSemana[i]}`))}`
      + `\n\n${t.c_dia_nota}${semData}`);

    const h = r.horaFavorita;
    const periodos = [[5, 12], [12, 19], [19, 24], [0, 5]]
      .map(([de, ate], i) => [t.periodos[i], r.porHora.slice(de, ate).reduce((a, b) => a + b, 0)]);
    const maxPeriodo = Math.max(...periodos.map((p) => p[1]));
    cartao('hora', t.c_hora_rotulo, t.hora(h), t.c_hora_sub(t.periodo(h)), t.c_hora_nome(h),
      `${t.c_hora_desc(h)}\n${linhas(periodos.map(([nome, n]) => `${nome}: ${barra(n, maxPeriodo)} ${n}`))}${semData}`);
  }

  if (r.melhorMes) {
    const meses = [...r.porMes].sort((a, b) => b[1] - a[1]).slice(0, 5);
    cartao('mes', t.c_mes_rotulo, t.mesAno(r.melhorMes[0], true), t.filmes(r.melhorMes[1]),
      t.c_mes_nome(t.mesAno(r.melhorMes[0])),
      `${t.c_mes_desc}\n${linhas(meses.map(([m, n]) => `${t.mesAno(m)} — ${t.filmes(n)}`))}${semData}`);
  }

  cartaoPainel();
  return lista;
}

function cartaoSessao(origem, t, noNuvio) {
  const [rotulo, valor, sub, nome, desc, link] = t.c_sessao;
  const capa = `${origem}/cartao.png?${new URLSearchParams({ r: rotulo, v: valor, s: sub, c: '0', m: t.marca_cartao })}`;
  return {
    id: `${PREFIXO}sessao`, type: 'movie', name: nome, poster: capa, posterShape: 'poster', description: noNuvio ? comEndereco(desc, origem) : desc,
    links: [{ name: link, category: t.link_categoria, url: `${origem}/` }],
  };
}

// ——— Capas dos cartões ———

// SVG para quem o mostra (Stremio no computador, navegadores); PNG para as
// aplicações de telemóvel e TV, que não mostram SVG. O PNG é feito pelo resvg
// e guardado na cache da Cloudflare: cada cartão só é desenhado uma vez.
function cartaoSvg(q) {
  return new Response(svgCartao(q), {
    headers: { ...CORS, 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
  });
}

let resvgPronto = null;
const FONTES = [inter400, inter600, inter800, interExt400, interExt600, interExt800].map((f) => new Uint8Array(f));

async function cartaoPng(pedido, url, contexto) {
  const cache = caches.default;
  const guardado = await cache.match(pedido);
  if (guardado) return guardado;
  resvgPronto ??= initWasm(resvgWasm);
  await resvgPronto;
  const png = new Resvg(svgCartao(url.searchParams), {
    fitTo: { mode: 'width', value: 300 },
    font: { fontBuffers: FONTES, loadSystemFonts: false, defaultFontFamily: 'Inter', sansSerifFamily: 'Inter' },
  }).render().asPng();
  // O conteúdo depende só do endereço, por isso pode ficar guardado muito tempo.
  const resposta = new Response(png, {
    headers: { ...CORS, 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=2592000, immutable' },
  });
  contexto.waitUntil(cache.put(pedido, resposta.clone()));
  return resposta;
}

// A capa de um filme, servida a partir daqui: o servidor das capas não deixa
// usá-las num canvas de outro sítio, e a retrospetiva desenha a do filme do
// ano na imagem que se descarrega. Só ids do IMDb, para não servir de
// intermediário a um endereço qualquer.
async function capaFilme(pedido, id, contexto) {
  const cache = caches.default;
  const guardado = await cache.match(pedido);
  if (guardado) return guardado;
  const original = await fetch(`https://images.metahub.space/poster/medium/${id}/img`);
  if (!original.ok) return new Response('Não encontrado', { status: 404, headers: CORS });
  const resposta = new Response(original.body, {
    headers: { ...CORS, 'Content-Type': original.headers.get('Content-Type') || 'image/jpeg', 'Cache-Control': 'public, max-age=604800' },
  });
  contexto.waitUntil(cache.put(pedido, resposta.clone()));
  return resposta;
}

// O que só o Cinemeta diz:
// - as revisões estimam-se pelo tempo a dar a dividir pela duração que o leitor
//   registou, e um stream com a duração errada multiplicava-as. Nos filmes que
//   contam como revistos, a duração do Cinemeta serve de confirmação (nos outros
//   não faz falta: uma duração maior só pode baixar as vezes);
// - quantos episódios tem uma série que foi marcada por inteiro como vista.
async function confirmarNoCinemeta(vistos, series = []) {
  const doImdb = (x) => /^tt\d+$/.test(x.id);
  const revistos = vistos.filter((f) => f.vezes > Math.max(1, f.marcado) && doImdb(f)).sort((a, b) => b.vezes - a.vezes).slice(0, MAX_FILMES);
  const inteiras = series.filter((s) => s.inteira && doImdb(s)).slice(0, MAX_SERIES);
  if (!revistos.length && !inteiras.length) return;
  const metas = {};
  await Promise.all([...revistos, ...inteiras].map(async (x) => {
    try {
      const r = await fetch(`${CINEMETA}${x.tipo || 'movie'}/${x.id}.json`, { cf: { cacheTtl: 7 * 86400, cacheEverything: true } });
      if (r.ok) metas[x.id] = resumirMeta((await r.json()).meta);
    } catch { /* fica o que o Stremio diz */ }
  }));
  acertarVezes(vistos, metas);
  acertarEpisodios(series, metas);
}

// ——— Stremio: a biblioteca ———

async function biblioteca(authKey) {
  const r = await fetch('https://api.strem.io/api/datastoreGet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authKey, collection: 'libraryItem', ids: [], all: true }),
  });
  const dados = await r.json().catch(() => ({}));
  if (dados.error) throw new SessaoInvalida(dados.error.message);
  if (!Array.isArray(dados.result)) throw new Error(`Resposta inesperada do Stremio (${r.status})`);
  return dados.result;
}

// ——— O painel ———

function painel(env, origem) {
  return env.ASSETS.fetch(new Request(`${origem}/`));
}

// ——— O que vai dentro do link ———
//
// Stremio: { k: a chave da sessão, f: o fuso, l: a língua }. Nuvio: { n: o segredo da sessão
// guardada, l: a língua em que foi criado }.

let chaveCache = null;
async function chave(env) {
  if (!env.SEGREDO) throw new Error('Falta o SEGREDO (wrangler secret put SEGREDO)');
  chaveCache ??= await chaveDe(env.SEGREDO);
  return chaveCache;
}

async function lerCfg(env, texto) {
  const demo = /^demo(?:-([a-z]{2}))?$/.exec(texto);
  if (demo) return { demo: true, f: 'Europe/Lisbon', l: linguaDe(demo[1] || 'pt') };
  if (!/^[A-Za-z0-9_-]{40,}$/.test(texto)) return null;
  try {
    return await decifrar(await chave(env), texto.startsWith(DO_NUVIO) ? texto.slice(DO_NUVIO.length) : texto);
  } catch {
    return null;
  }
}
