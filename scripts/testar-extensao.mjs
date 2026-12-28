// Confirma a extensão do princípio ao fim (node scripts/testar-extensao.mjs): o Worker,
// tal como se publica, a correr no Miniflare, com um Nuvio e um Stremio de mentira. Passa
// pela sessão do Nuvio que o servidor guarda (renovar, falhas, fim, desligar, o que fica
// escrito no disco) e pelos links do Stremio, que têm de continuar como estavam.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lerHistorico } from '../public/nuvio.js';
import { textos, textosDoNuvio, LINGUAS } from '../public/textos.js';
import { chaveDe, decifrar } from '../src/cifra.js';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const wrangler = createRequire(import.meta.url).resolve('wrangler');
const { Miniflare, Response, convertV4MiniflareOptions } = createRequire(wrangler)('miniflare');
const SITE = 'https://piratestats.stream';
const SEGREDO = 'segredo de teste';
const DIA = 24 * 3600 * 1000;

let falhas = 0;
const confere = (nome, obtido, esperado) => {
  const [a, b] = [JSON.stringify(obtido), JSON.stringify(esperado)];
  if (a !== b) falhas++;
  console.log(`${a === b ? 'ok   ' : 'FALHA'} ${nome}${a === b ? '' : ` — deu ${a}, devia dar ${b}`}`);
};
const seccao = (nome) => console.log(`\n${nome}`);
const resposta = (corpo, estado = 200) => new Response(corpo === null ? null : JSON.stringify(corpo), { status: estado });

// ——— O Nuvio de mentira ———
//
// As chaves seguem as regras do GoTrue, o servidor de contas que o Nuvio usa: renovar dá uma
// chave nova e revoga a que se usou. A revogada ainda é aceite se for a mãe da que está ativa
// (a resposta perdeu-se pelo caminho); usar uma mais antiga termina a sessão.

const dia = (d, h = 21) => Date.UTC(2026, 0, d, h);
const visto = (id, tipo, nome, quando, season = null, episode = null) => ({ content_id: id, content_type: tipo, title: nome, season, episode, watched_at: quando });
const HISTORICO = {
  vistos: [
    visto('tt0111161', 'movie', 'The Shawshank Redemption', dia(3)),
    visto('tt0068646', 'movie', '', dia(10, 15)),
    visto('tt0109830', 'movie', 'Forrest Gump', dia(17)),
    ...[1, 2, 3, 4].map((e) => visto('tt0903747', 'series', 'Breaking Bad', dia(4 + e), 1, e)),
  ],
  progresso: [{ content_id: 'tt0133093', content_type: 'movie', video_id: 'tt0133093', season: null, episode: null, position: 3000000, duration: 8160000, last_watched: dia(12) }],
  biblioteca: [{ content_id: 'tt0068646', content_type: 'movie', name: 'The Godfather', poster: 'https://exemplo/godfather.jpg', added_at: dia(1) }],
};
const RPC = { sync_pull_watched_items: 'vistos', sync_pull_watch_progress: 'progresso', sync_pull_library: 'biblioteca' };

const nuvio = { sessoes: [], duracao: 7200, avaria: null, perderResposta: false, renovacoes: 0, leituras: 0, saidas: 0, n: 0 };

function darAcesso(s) {
  const acesso = `acesso-${++nuvio.n}`;
  s.acessos.set(acesso, Date.now() + nuvio.duracao * 1000);
  return resposta({ access_token: acesso, refresh_token: s.chaves.at(-1), expires_in: nuvio.duracao });
}
// O que o navegador tem depois de o código da extensão ser confirmado.
async function entrar() {
  const s = { chaves: [`renovar-${++nuvio.n}`], acessos: new Map(), viva: true };
  nuvio.sessoes.push(s);
  const j = await darAcesso(s).json();
  return { s, chaves: { acesso: j.access_token, renovar: j.refresh_token, expira: Date.now() + j.expires_in * 1000 } };
}
const recusada = (codigo) => resposta({ code: 400, error_code: codigo, msg: `Invalid Refresh Token (${codigo})` }, 400);

async function pedidoAoNuvio(url, pedido) {
  if (url.pathname === '/.well-known/nuvio') return resposta({ service: 'nuvio', publishable_key: 'chave-publica' });
  if (pedido.headers.get('apikey') !== 'chave-publica') return resposta({ message: 'No API key found in request' }, 401);
  if (nuvio.avaria) return nuvio.avaria();
  const corpo = await pedido.json().catch(() => ({}));
  const token = (pedido.headers.get('Authorization') || '').replace('Bearer ', '');

  if (url.pathname === '/auth/v1/token') {
    nuvio.renovacoes++;
    const s = nuvio.sessoes.find((x) => x.chaves.includes(corpo.refresh_token));
    if (!s?.viva) return recusada('refresh_token_not_found');
    const geracoes = s.chaves.length - 1 - s.chaves.indexOf(corpo.refresh_token);
    if (geracoes > 1) { s.viva = false; return recusada('refresh_token_already_used'); }
    if (!geracoes) s.chaves.push(`renovar-${++nuvio.n}`);
    const r = darAcesso(s);
    if (!nuvio.perderResposta) return r;
    nuvio.perderResposta = false;
    return new Response('<html>502 Bad Gateway</html>', { status: 502 });
  }

  const s = nuvio.sessoes.find((x) => x.viva && x.acessos.get(token) > Date.now());
  if (!s) return resposta({ code: 'PGRST303', message: 'JWT expired' }, 401);
  if (url.pathname === '/auth/v1/logout') {
    nuvio.saidas++;
    s.viva = false;
    return new Response(null, { status: 204 });
  }
  const parte = RPC[url.pathname.replace('/rest/v1/rpc/', '')];
  if (!parte) return resposta({ message: `não esperava ${url.pathname}` }, 404);
  if (parte === 'progresso') nuvio.leituras++;
  if (corpo.p_profile_id !== 1 || corpo.p_page > 1 || corpo.p_offset > 0) return resposta([]);
  return resposta(HISTORICO[parte]);
}

// ——— O Stremio de mentira ———

const DO_STREMIO = JSON.parse(fs.readFileSync(path.join(RAIZ, 'src/demo.json'), 'utf8'));
let pedidosAoStremio = 0;

async function outroServidor(pedido) {
  const url = new URL(pedido.url);
  if (url.host === 'api.nuvio.tv') return pedidoAoNuvio(url, pedido);
  if (url.host === 'api.strem.io') {
    pedidosAoStremio++;
    const { authKey } = await pedido.json();
    return resposta(authKey === 'chave-do-stremio' ? { result: DO_STREMIO } : { error: { message: 'Session does not exist' } });
  }
  return new Response('', { status: 404 }); // o Cinemeta: sem confirmação, ficam as contas do Stremio
}

// ——— O Worker ———

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'extensao-')); // um caminho curto: o Windows não abre os muito compridos
const guardado = path.join(pasta, 'guardado');
execFileSync(process.execPath, [path.join(path.dirname(wrangler), '../bin/wrangler.js'), 'deploy', '--dry-run', '--outdir', path.join(pasta, 'worker')], { cwd: RAIZ, stdio: 'pipe' });
const ficheiros = fs.readdirSync(path.join(pasta, 'worker')).filter((f) => /\.(js|wasm|ttf)$/.test(f)).sort((a, b) => b.endsWith('.js') - a.endsWith('.js'));

let mf;
const ligarWorker = async () => {
  mf = new Miniflare(convertV4MiniflareOptions({
    modulesRoot: path.join(pasta, 'worker'),
    modules: ficheiros.map((f) => ({ type: f.endsWith('.js') ? 'ESModule' : f.endsWith('.wasm') ? 'CompiledWasm' : 'Data', path: path.join(pasta, 'worker', f) })),
    compatibilityDate: /compatibility_date = "(.+?)"/.exec(fs.readFileSync(path.join(RAIZ, 'wrangler.toml'), 'utf8'))[1],
    bindings: { SEGREDO },
    serviceBindings: { ASSETS: () => new Response('o painel') },
    durableObjects: { SESSOES_NUVIO: { className: 'SessaoNuvio', useSQLite: true } },
    resourcePersistencePath: guardado,
    outboundService: outroServidor,
    handleStructuredLogs: () => {}, // os erros que o Worker escreve são os das avarias de propósito
  }));
  await mf.ready;
};
// O que está só em memória perde-se, como quando a Cloudflare desliga o objeto por falta de uso.
const reiniciar = async (entretanto) => { await mf.dispose(); entretanto?.(); await ligarWorker(); };

async function pedir(caminho, corpo) {
  const r = await mf.dispatchFetch(SITE + caminho, corpo && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const texto = await r.text();
  try { return { estado: r.status, ...JSON.parse(texto) }; } catch { return { estado: r.status, texto }; }
}
const ligar = (dados) => pedir('/api/ligar', { fuso: 'Europe/Lisbon', lingua: 'pt', ...dados });
const cartoes = async (cfg) => (await pedir(`/${cfg}/catalog/movie/mv-estatisticas.json`)).metas;
const ids = (r) => r.metas?.map((m) => m.id);

// O que o Worker deixou no disco (lê-se com ele parado): uma base de dados por objeto, e a
// dos alarmes, com as horas em nanossegundos.
function noDisco() {
  const achar = (p) => fs.readdirSync(p, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? achar(path.join(p, f.name)) : path.join(p, f.name)));
  return achar(guardado);
}
function comBase(ficheiro, fazer) {
  const base = new DatabaseSync(ficheiro);
  try { return fazer(base); } finally { base.close(); }
}
const objetos = () => noDisco().filter((f) => /[0-9a-f]{64}\.sqlite$/.test(f));
const temTabela = (base, nome) => base.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').all(nome).length > 0;
const comDados = () => objetos().filter((f) => comBase(f, (base) => temTabela(base, '_cf_KV') && base.prepare('SELECT 1 FROM _cf_KV').all().length)).length;
const nosAlarmes = (fazer) => comBase(noDisco().find((f) => /SessaoNuvio.metadata\.sqlite$/.test(f)), fazer);
// Daqui a quantos dias toca cada um.
const alarmes = () => nosAlarmes((base) => base.prepare('SELECT CAST(scheduled_time / 1000000 AS REAL) AS quando FROM _cf_ALARM').all())
  .map((a) => Math.round((a.quando - Date.now()) / DIA));
// Passa o alarme para agora. A hora está em dois sítios, e só toca se forem iguais.
function tocarJa() {
  const agora = `${Date.now() - 1000}000000`;
  nosAlarmes((base) => base.exec(`UPDATE _cf_ALARM SET scheduled_time = ${agora}`));
  for (const f of objetos()) comBase(f, (base) => { if (temTabela(base, '_cf_METADATA')) base.exec(`UPDATE _cf_METADATA SET value = ${agora} WHERE key = 1`); });
}

try {
  await ligarWorker();

  seccao('Os links do Stremio continuam como estavam');
  const geral = await pedir('/manifest.json');
  confere('por configurar', [geral.id, geral.behaviorHints.configurationRequired, !!geral.stremioAddonsConfig], ['community.estatisticas.filmes', true, true]);
  // Feito pela versão 1.10.0, com a chave "chave-do-stremio", Lisboa e francês.
  const antigo = 'aUb9lzAkc0YCEg7GGucp8b5pnF9atDykocfwI7hqMCqTvJtlL7ACQGBswTROQVuMXT_wTWMDimowhIxKAOoabcn9z4yIQ3qh20VXZaW4wO6Q';
  const mAntigo = await pedir(`/${antigo}/manifest.json`);
  confere('um link da versão anterior abre', [mAntigo.id, mAntigo.description, mAntigo.catalogs?.[1].extra[0].options, !!mAntigo.stremioAddonsConfig],
    ['community.estatisticas.filmes', textos('fr').ext_descricao, textos('fr').ordens, true]);
  confere('… com os cartões', (await cartoes(antigo)).length > 5, true);
  const bAntigo = await pedir(`/${antigo}/biblioteca.json`);
  confere('… e com o painel', [bAntigo.itens.length, bAntigo.demo, bAntigo.lingua], [DO_STREMIO.length, false, 'fr']);
  const novo = await ligar({ authKey: 'chave-do-stremio' });
  confere('ligar uma conta', [novo.estado, /^[A-Za-z0-9_-]{40,}$/.test(novo.cfg), novo.cfg.startsWith('nuvio-')], [200, true, false]);
  const mudado = await ligar({ cfg: antigo, lingua: 'de' });
  confere('mudar a língua dá um link novo', [mudado.cfg !== antigo, (await pedir(`/${mudado.cfg}/manifest.json`)).description], [true, textos('de').ext_descricao]);
  confere('sem sessão', [(await ligar({ authKey: 'outra' })).estado, (await ligar({})).estado, (await pedir('/abc/manifest.json')).estado], [401, 400, 404]);
  const semSessao = (await ligar({ authKey: 'chave-do-stremio', lingua: 'en' })).cfg;
  const demo = await pedir('/demo-es/manifest.json');
  confere('o exemplo', [demo.name.endsWith(textos('es').ext_exemplo), (await cartoes('demo-es')).length > 5], [true, true]);
  confere('a página de configurar', (await pedir(`/${antigo}/configure`)).texto, 'o painel');
  confere('nada disto vai ao Nuvio, nem fica guardado', [nuvio.renovacoes + nuvio.leituras, semSessao.length > 40], [0, true]);

  seccao('Ligar uma conta do Nuvio');
  pedidosAoStremio = 0;
  const conta = await entrar();
  const ligada = await ligar({ nuvio: { ...conta.chaves, perfil: 1 } });
  const cfg = ligada.cfg;
  confere('dá um link do Nuvio', [ligada.estado, /^nuvio-[A-Za-z0-9_-]{40,}$/.test(cfg)], [200, true]);
  const pt = textosDoNuvio(textos('pt'));
  const m = await pedir(`/${cfg}/manifest.json`);
  confere('tem o seu próprio id, sem a assinatura do Stremio', [m.id, 'stremioAddonsConfig' in m, m.behaviorHints], ['community.estatisticas.filmes.nuvio', false, { configurable: true, configurationRequired: false }]);
  confere('fala do Nuvio', [m.description, m.catalogs.map((c) => c.name)], [pt.ext_descricao, [pt.cat_estatisticas, pt.cat_vistos]]);
  confere('sem "Mais revistos", que o Nuvio não sabe', m.catalogs[1].extra[0].options, [pt.ordens[0], pt.ordens[1], pt.ordens[3]]);
  const fila = await cartoes(cfg);
  confere('os cartões', fila.map((c) => c.id), ['mvest:total', 'mvest:episodios', 'mvest:ano', 'mvest:ultimo', 'mvest:dia', 'mvest:hora', 'mvest:mes', 'mvest:painel']);
  confere('três filmes', new URL(fila[0].poster).searchParams.get('v'), '3');
  confere('nenhum fala do Stremio', JSON.stringify(fila).includes('Stremio'), false);
  const doPainel = (await pedir(`/${cfg}/meta/movie/mvest:painel.json`)).meta;
  confere('o do painel diz o endereço, e não fala do link', doPainel.description, `${pt.c_painel[4].split('\n\n')[0]}\n\npiratestats.stream`);
  confere('… que mesmo assim lá está', doPainel.links[0].url, `${SITE}/${cfg}/configure`);
  confere('os filmes, do mais recente para o mais antigo', ids(await pedir(`/${cfg}/catalog/movie/mv-vistos.json`)), ['tt0109830', 'tt0068646', 'tt0111161']);
  confere('… e de A a Z', ids(await pedir(`/${cfg}/catalog/movie/mv-vistos/genre=${encodeURIComponent(pt.ordens[3])}.json`)), ['tt0109830', 'tt0068646', 'tt0111161']);
  const { estado, ...doLink } = await pedir(`/${cfg}/biblioteca.json`);
  confere('o painel recebe o mesmo que leria do Nuvio', [estado, doLink], [200, JSON.parse(JSON.stringify({ ...lerHistorico(HISTORICO), lingua: 'pt' }))]);
  confere('leu o histórico uma só vez, sem renovar a chave', [nuvio.leituras, nuvio.renovacoes, pedidosAoStremio], [1, 0, 0]);
  const vazia = await ligar({ nuvio: { ...(await entrar()).chaves, perfil: 2 } });
  confere('um perfil sem nada visto', (await cartoes(vazia.cfg)).map((c) => [c.id, c.description]), [['mvest:vazio', pt.c_vazio[3]]]);
  const mal = [{ acesso: 'a', renovar: 'b' }, { acesso: '', renovar: 'b', perfil: 1 }, { acesso: 'a', perfil: 1 }, { acesso: 'a', renovar: 'b', perfil: '1' }, { acesso: 'a'.repeat(9000), renovar: 'b', perfil: 1 }];
  confere('pedidos com falhas', (await Promise.all(mal.map((x) => ligar({ nuvio: x })))).map((r) => r.estado), [400, 400, 400, 400, 400]);
  const naoServe = await ligar({ nuvio: { acesso: 'inventada', renovar: 'inventada', expira: Date.now() + 3600 * 1000, perfil: 1 } });
  confere('uma sessão que o Nuvio não conhece', [naoServe.estado, naoServe.erro], [401, 'sessao']);

  seccao('O que fica guardado');
  const { n: segredo } = await decifrar(await chaveDe(SEGREDO), cfg.slice('nuvio-'.length));
  let bytes;
  await reiniciar(() => {
    confere('uma sessão por link, e nenhuma das recusadas', comDados(), 2);
    bytes = Buffer.concat(noDisco().map((f) => fs.readFileSync(f))).toString('latin1');
    confere('apaga-se ao fim de 180 dias sem uso', alarmes(), [180, 180]);
  });
  const segredos = { 'as chaves do Nuvio': ['acesso-', 'renovar-'], 'o histórico': ['Godfather', 'tt0068646', 'Breaking'], 'o segredo do link': [segredo], 'o fuso e a língua': ['Lisbon', 'lingua'] };
  for (const [nome, lista] of Object.entries(segredos)) confere(`não se consegue ler: ${nome}`, lista.filter((x) => bytes.includes(x)), []);

  seccao('Renovar a sessão');
  nuvio.duracao = 60; // a chave de acesso está sempre a acabar: renova-se a cada leitura
  conta.s.acessos.clear();
  const contar = () => { const c = [nuvio.renovacoes, nuvio.leituras]; nuvio.renovacoes = 0; nuvio.leituras = 0; return c; };
  contar();
  await reiniciar();
  const aoMesmoTempo = await Promise.all(['manifest.json', 'manifest.json', 'catalog/movie/mv-estatisticas.json', 'catalog/movie/mv-vistos.json', 'meta/movie/mvest:total.json', 'meta/movie/mvest:ano.json', 'biblioteca.json'].map((x) => pedir(`/${cfg}/${x}`)));
  confere('sete pedidos ao mesmo tempo', aoMesmoTempo.map((r) => r.estado), [200, 200, 200, 200, 200, 200, 200]);
  confere('… renovam e leem uma só vez', contar(), [1, 1]);
  for (let i = 0; i < 4; i++) {
    await reiniciar();
    await cartoes(cfg);
  }
  confere('cada chave nova fica guardada', [contar(), conta.s.viva, conta.s.chaves.length], [[4, 4], true, 6]);
  nuvio.duracao = 7200;
  await reiniciar();
  await cartoes(cfg);
  await reiniciar();
  await cartoes(cfg);
  confere('uma chave de acesso que ainda serve não se renova', contar(), [1, 2]);
  conta.s.acessos.clear();
  await reiniciar();
  confere('se o Nuvio deixar de a aceitar antes do tempo, renova-se', [(await cartoes(cfg)).length, contar()], [8, [1, 1]]);

  seccao('Quando o Nuvio falha');
  nuvio.duracao = 60;
  conta.s.acessos.clear();
  await reiniciar();
  await cartoes(cfg);
  await reiniciar();
  nuvio.perderResposta = true;
  confere('a resposta de uma renovação perde-se', (await pedir(`/${cfg}/catalog/movie/mv-estatisticas.json`)).estado, 500);
  confere('… e à segunda já dá', [(await cartoes(cfg)).length, conta.s.viva], [8, true]);
  const AVARIAS = {
    'em baixo': () => new Response('<html>500</html>', { status: 500 }),
    'pedidos a mais': () => resposta({ code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }, 429),
    'renovações ao mesmo tempo': () => resposta({ code: 409, error_code: 'conflict', msg: 'Too many concurrent token refresh requests' }, 409),
    'chave pública recusada': () => resposta({ message: 'Invalid authentication credentials' }, 401),
  };
  for (const [nome, avaria] of Object.entries(AVARIAS)) {
    await reiniciar();
    nuvio.avaria = avaria;
    const durante = [(await pedir(`/${cfg}/catalog/movie/mv-estatisticas.json`)).estado, (await pedir(`/${cfg}/manifest.json`)).estado, (await ligar({ cfg, lingua: 'fr' })).estado];
    nuvio.avaria = null;
    confere(`${nome}: a extensão espera, e volta sozinha`, [durante, (await cartoes(cfg)).length], [[500, 200, 500], 8]);
  }

  seccao('Mudar a língua');
  const en = textosDoNuvio(textos('en'));
  const mudada = await pedir('/api/ligar', { cfg, fuso: 'America/New_York', lingua: 'en' });
  confere('o link fica o mesmo', [mudada.estado, mudada.cfg === cfg], [200, true]);
  confere('a extensão passa a inglês', [(await pedir(`/${cfg}/manifest.json`)).description, (await cartoes(cfg)).at(-1).name], [en.ext_descricao, en.c_painel[3]]);
  await reiniciar();
  confere('… e assim fica', [(await pedir(`/${cfg}/manifest.json`)).description, (await pedir(`/${cfg}/biblioteca.json`)).lingua], [en.ext_descricao, 'en']);
  for (const l of ['xx', 'toString']) confere(`uma língua que não existe (${l}) não muda nada`, [(await pedir('/api/ligar', { cfg, lingua: l })).estado, (await pedir(`/${cfg}/manifest.json`)).description], [200, en.ext_descricao]);

  seccao('Desligar');
  const outra = await entrar();
  const paraDesligar = (await ligar({ nuvio: { ...outra.chaves, perfil: 1 }, lingua: 'fr' })).cfg;
  confere('desliga', await pedir('/api/desligar', { cfg: paraDesligar }), { estado: 200, desligada: true });
  confere('… e termina a sessão no Nuvio, sem mexer na outra', [nuvio.saidas, outra.s.viva, conta.s.viva], [1, false, true]);
  const fr = textosDoNuvio(textos('fr'));
  const cartaoFim = (await cartoes(paraDesligar))[0];
  confere('o link mostra que a ligação acabou, na sua língua', [cartaoFim.name, cartaoFim.description], [fr.c_sessao[3], `${fr.c_sessao[4].split('\n\n')[0]}\n\npiratestats.stream`]);
  confere('… também na página do cartão e no painel', [(await pedir(`/${paraDesligar}/meta/movie/mvest:total.json`)).meta.name, (await pedir(`/${paraDesligar}/biblioteca.json`)).estado, (await ligar({ cfg: paraDesligar })).estado], [fr.c_sessao[3], 401, 401]);
  confere('… mas a extensão continua a abrir', (await pedir(`/${paraDesligar}/manifest.json`)).description, fr.ext_descricao);
  confere('desligar outra vez não faz mal', (await pedir('/api/desligar', { cfg: paraDesligar })).estado, 200);
  nuvio.avaria = AVARIAS['em baixo'];
  confere('desliga mesmo com o Nuvio em baixo', (await pedir('/api/desligar', { cfg: vazia.cfg })).estado, 200);
  nuvio.avaria = null;
  confere('os links do Stremio não se desligam aqui', [(await pedir('/api/desligar', { cfg: antigo })).estado, (await pedir('/api/desligar', {})).estado], [404, 404]);
  await reiniciar(() => confere('não fica nada guardado das desligadas', [comDados(), alarmes().length], [1, 1]));

  seccao('Quando a sessão acaba no Nuvio');
  conta.s.viva = false;
  // Na língua do link: a que se escolheu depois foi apagada com o resto.
  confere('a extensão pede para a voltar a ligar', (await cartoes(cfg)).map((c) => c.name), [pt.c_sessao[3]]);
  await reiniciar(() => confere('… e apaga o que tinha', [comDados(), alarmes().length], [0, 0]));
  contar();
  confere('… sem voltar a perguntar ao Nuvio', [(await cartoes(cfg)).length, contar()], [1, [0, 0]]);

  seccao('Ao fim de 180 dias sem uso');
  const esquecida = (await ligar({ nuvio: { ...(await entrar()).chaves, perfil: 1 } })).cfg;
  confere('funciona', (await cartoes(esquecida)).length, 8);
  await reiniciar(() => { confere('está guardada', comDados(), 1); tocarJa(); });
  await new Promise((ok) => { setTimeout(ok, 1500); });
  confere('quando chega a hora, desliga-se', (await cartoes(esquecida)).map((c) => c.name), [pt.c_sessao[3]]);
  await reiniciar(() => confere('… e não fica nada', [comDados(), alarmes().length], [0, 0]));

  seccao('Nas dez línguas');
  nuvio.duracao = 7200;
  const cada = (await ligar({ nuvio: { ...(await entrar()).chaves, perfil: 1 } })).cfg;
  for (const l of Object.keys(LINGUAS)) {
    await ligar({ cfg: cada, lingua: l });
    const [mf1, c1, seguir] = [await pedir(`/${cada}/manifest.json`), await cartoes(cada), textosDoNuvio(textos(l))];
    const tudo = JSON.stringify([mf1, c1]);
    confere(`${l}: ${c1[0].name}`, [mf1.description === seguir.ext_descricao, c1.length, /Stremio|undefined|NaN/.test(tudo), tudo.includes('Nuvio')], [true, 8, false, true]);
  }
} finally {
  await mf?.dispose();
  fs.rmSync(pasta, { recursive: true, force: true });
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
