// O painel: entrar na conta do Stremio ou do Nuvio, ler a biblioteca, ir
// buscar os detalhes de cada filme e série ao Cinemeta e desenhar as estatísticas.

import { lerBiblioteca, lerSeries, lerSeriesComDatas, juntarContas, acertarVezes, acertarEpisodios, resumoCompleto, resumoSeries, resumoGeral, maisRecente, maisAntigo, resumirMeta, partes, horasDe, anoDaRetrospetiva, retrospetiva } from '/estatisticas.js';
import { anosDeEstreia } from '/anos.js';
import { prepararRetrospetiva, abrirRetrospetiva } from '/retrospetiva.js';
import { procurarPessoas, perfilDaPessoa, chavePessoa } from '/pessoas.js';
import { textos, linguaDe, LINGUAS } from '/textos.js';
import * as nuvio from '/nuvio.js';
import { criarPartilha, lerPartilha, ePartilha, LINK_COMPRIDO } from '/partilhar.js';
import { DE_OUTRO } from '/textos-partilha.js';

const $ = (s) => document.querySelector(s);
const FUSO_DAQUI = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Lisbon';
let FUSO = FUSO_DAQUI; // numa página partilhada, as horas já vêm certas, escritas em UTC
const API = 'https://api.strem.io/api/';
const LINK = 'https://link.stremio.com/api/v2/';
const CINEMETA = 'https://v3-cinemeta.strem.io/meta/';
const CHAVE_SESSAO = 'mv-sessao'; // a do Stremio
const CHAVE_NUVIO = 'mv-sessao-nuvio';
const CHAVE_VISTA = 'mv-vista'; // com as duas contas: 'juntos', 'stremio' ou 'nuvio'
const CHAVE_METAS = 'mv-metas-v2';
const CHAVE_PESSOAS = 'mv-pessoas-v1';
const CHAVE_LINGUA = 'mv-lingua';

const guardado = {
  ler(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  escrever(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem espaço ou bloqueado */ } },
  apagar(k) { try { localStorage.removeItem(k); } catch { /* idem */ } },
};

const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const duracao = (min) => (min >= 60 ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}min` : `${min} min`);

// /<cfg>/configure é o que o Stremio abre no botão "Configurar" da extensão.
const caminho = location.pathname.split('/').filter(Boolean);
const eDemo = (x) => /^demo(-[a-z]{2})?$/.test(x || '');
const cfgDoStremio = caminho.length === 2 && caminho[1] === 'configure' && !eDemo(caminho[0]) ? caminho[0] : null;
const parametros = new URLSearchParams(location.search);
const pedeExemplo = eDemo(caminho[0]) || parametros.has('exemplo');
// ?retrospetiva=2025 mostra a retrospetiva desse ano fora de dezembro e janeiro.
const ANO_RETRO_PEDIDO = /^\d{4}$/.test(parametros.get('retrospetiva') || '') ? Number(parametros.get('retrospetiva')) : null;

// ——— Língua ———

const linguaEscolhida = parametros.get('lang') || guardado.ler(CHAVE_LINGUA);
// base: as frases na língua escolhida; t: as frases para a conta aberta.
let base = textos(linguaDe(linguaEscolhida, navigator.languages || [], navigator.language));
let t = base;

// O Nuvio e o Stremio dizem-se da mesma maneira em todas as línguas do site
// (acabam ambos em "-io": "do Stremio" / "do Nuvio", "Stremio’ya" / "Nuvio’ya"),
// por isso estas frases servem para o Nuvio trocando só o nome. A exceção é o
// polaco "ze Stremio", que com o Nuvio é "z Nuvio".
const COM_O_NOME = ['entrar_link', 'campo_email', 'passo1', 'a_ler', 'sem_filmes',
  'abrir_stremio', 'continuar_stremio', 'rodape', 'erro_ligacao', 'erro_recarregar', 'erro_sessao',
  'juntar_conta'];
const comNomeNuvio = (x) => (typeof x === 'function'
  ? (...a) => comNomeNuvio(x(...a))
  : String(x).replace(/\bze Stremio/g, 'z Nuvio').replace(/Stremio/g, 'Nuvio').replace(/stremio/g, 'nuvio'));
// Na página de outra pessoa, as frases não tratam por "tu" quem a está a ver.
const deOutraPessoa = new WeakMap();
function frases() {
  if (!partilhada) return base;
  if (!deOutraPessoa.has(base)) deOutraPessoa.set(base, { ...base, ...DE_OUTRO[base.lingua] });
  return deOutraPessoa.get(base);
}
const doNuvio = new WeakMap();
function textosDe(conta) {
  const f = frases();
  if (conta !== 'nuvio') return f;
  if (!doNuvio.has(f)) {
    doNuvio.set(f, {
      ...f,
      ...Object.fromEntries(COM_O_NOME.map((k) => [k, comNomeNuvio(f[k])])),
      erro_senha: f.erro_senha_nuvio, // o Nuvio só tem email e palavra-passe
    });
  }
  return doNuvio.get(f);
}

const seletor = $('#lingua');
seletor.innerHTML = Object.entries(LINGUAS).map(([codigo, nome]) => `<option value="${codigo}" lang="${codigo}">${nome}</option>`).join('');

let ultimoErro = null;
let ultimoDesenho = null;

// data-app="stremio" ou "nuvio" fixa a conta de um texto; os outros seguem a conta aberta.
function aplicarTextos() {
  t = textosDe(contaAberta());
  document.documentElement.lang = t.local;
  document.title = t.titulo;
  document.querySelector('meta[name="description"]').content = t.descricao_pagina;
  seletor.value = t.lingua;
  for (const el of document.querySelectorAll('[data-t]')) {
    const chave = el.dataset.t;
    const tx = el.dataset.app ? textosDe(el.dataset.app) : t;
    if (chave.endsWith('_html')) el.innerHTML = tx[chave];
    else el.textContent = tx[chave];
  }
  for (const el of document.querySelectorAll('[data-t-aria]')) el.setAttribute('aria-label', t[el.dataset.tAria]);
  for (const el of document.querySelectorAll('[data-t-dica]')) el.title = t[el.dataset.tDica];
  if (ultimoErro) erroEntrada(...ultimoErro);
  if (ultimoErroPerfil) erroPerfil(ultimoErroPerfil);
}

seletor.addEventListener('change', () => {
  if (janelaFilmes.open) fecharPagina();
  base = textos(seletor.value);
  guardado.escrever(CHAVE_LINGUA, base.lingua);
  aplicarTextos();
  if (ultimoDesenho) desenhar(...ultimoDesenho);
});

// ——— Vistas ———

// As contas deste navegador: a do Stremio ({ authKey, nome }) e a do Nuvio
// ({ conta: 'nuvio', acesso, renovar, expira, perfil, nome, perfis }). Pode
// haver as duas, e então o painel junta-as (ou mostra só uma, à escolha).
const contas = { stremio: null, nuvio: null };
function guardarContas() {
  if (contas.stremio) guardado.escrever(CHAVE_SESSAO, contas.stremio);
  else guardado.apagar(CHAVE_SESSAO);
  if (contas.nuvio) guardado.escrever(CHAVE_NUVIO, contas.nuvio);
  else guardado.apagar(CHAVE_NUVIO);
}

// modo: null (por entrar), 'conta' (Stremio), 'nuvio', 'juntos' (Stremio e
// Nuvio), 'stremio' (aberto a partir da extensão), 'demo' ou 'partilhada' (a
// página de outra pessoa, aberta com um link de partilhar.js).
let estado = { modo: null, cfg: null };
// { modo, nome, criado, … } da página partilhada que está aberta.
let partilhada = null;
// De que contas vêm os números que estão à vista.
const origem = () => (estado.modo === 'partilhada' ? partilhada.modo : estado.modo);
const agoraMs = () => partilhada?.criado ?? Date.now();
const contaAberta = () => (origem() === 'nuvio' ? 'nuvio' : 'stremio');
const leStremio = () => estado.modo === 'conta' || estado.modo === 'juntos';
const leNuvio = () => estado.modo === 'nuvio' || estado.modo === 'juntos';
const temConta = () => !!(contas.stremio || contas.nuvio);
const VISTA_DO_MODO = { conta: 'stremio', nuvio: 'nuvio', juntos: 'juntos' };

// O modo das contas guardadas: com as duas, a vista escolhida da última vez.
function modoDasContas() {
  if (contas.stremio && contas.nuvio) {
    const v = guardado.ler(CHAVE_VISTA);
    return v === 'stremio' ? 'conta' : v === 'nuvio' ? 'nuvio' : 'juntos';
  }
  return contas.nuvio ? 'nuvio' : contas.stremio ? 'conta' : null;
}

function mostrar(vista) {
  for (const v of ['entrada', 'carregar', 'painel']) $(`#vista-${v}`).hidden = v !== vista;
  const noPainel = vista === 'painel';
  // A extensão lê a biblioteca do Stremio; só com o Nuvio fica só o painel.
  const deOutro = estado.modo === 'partilhada';
  $('#instalar').hidden = !noPainel || deOutro || estado.modo === 'nuvio';
  $('#partilhar').hidden = !noPainel || deOutro || estado.modo === 'demo';
  $('#trocar-perfil').hidden = !noPainel || !leNuvio() || !(contas.nuvio?.perfis > 1);
  $('#sair').hidden = !noPainel || deOutro || estado.modo === 'demo';
  // Com as duas contas, escolher o que ver; com uma, juntar a outra.
  const duas = !!(contas.stremio && contas.nuvio);
  $('#contas').hidden = !noPainel || !VISTA_DO_MODO[estado.modo];
  $('#vista-contas').hidden = !duas;
  $('#juntar').hidden = duas;
  $('#juntar').dataset.app = contas.stremio ? 'nuvio' : 'stremio';
  for (const b of document.querySelectorAll('[data-vista]')) {
    b.setAttribute('aria-pressed', String(b.dataset.vista === VISTA_DO_MODO[estado.modo]));
  }
  if (vista === 'entrada') {
    $('#caixa-entrar').hidden = false;
    $('#caixa-codigo').hidden = true;
    $('#caixa-perfil').hidden = true;
    // Já com uma conta: entrar na outra (para as juntar), ou voltar ao painel.
    $('#entrar-link').hidden = !!contas.stremio;
    $('#entrar-nuvio').hidden = !!contas.nuvio;
    $('#ver-exemplo').hidden = temConta();
    $('#voltar-painel').hidden = !temConta();
    $('#form-login .servico').hidden = temConta();
    if (temConta()) escolherServico(contas.stremio ? 'nuvio' : 'stremio');
    ultimoDesenho = null;
  }
  aplicarTextos();
  window.scrollTo(0, 0);
}

// Guarda a chave do erro (e a conta) para o voltar a escrever se a língua mudar.
function erroEntrada(chave, conta = contaAberta()) {
  ultimoErro = chave ? [chave, conta] : null;
  const el = $('#erro-entrada');
  el.textContent = chave ? textosDe(conta)[chave] : '';
  el.hidden = !chave;
}

function progresso(fracao, texto, detalhe) {
  if (texto) $('#carregar-texto').textContent = texto;
  $('#carregar-detalhe').innerHTML = detalhe ? esc(detalhe) : '&nbsp;';
  $('#progresso > div').style.width = `${Math.round(fracao * 100)}%`;
  $('#progresso').setAttribute('aria-valuenow', String(Math.round(fracao * 100)));
}

// ——— Stremio ———

async function stremio(metodo, corpo) {
  const r = await fetch(API + metodo, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  const j = await r.json();
  if (j.error) {
    const e = new Error(j.error.message);
    e.doStremio = true;
    throw e;
  }
  return j.result;
}

let cancelarLink = null;

// O código a confirmar na página do Stremio ou do Nuvio.
function mostrarCodigo(codigo, link, conta) {
  $('#codigo').textContent = codigo;
  $('#abrir-link').href = link;
  $('#passo1').dataset.app = conta;
  $('#passo1').textContent = textosDe(conta).passo1;
  $('#caixa-entrar').hidden = true;
  $('#caixa-codigo').hidden = false;
  $('#abrir-link').focus();
}

async function entrarComLink() {
  erroEntrada(null);
  const botao = $('#entrar-link');
  botao.disabled = true;
  let codigo;
  try {
    const r = await fetch(`${LINK}create?type=Create`).then((x) => x.json());
    codigo = r.result;
    if (!codigo?.code) throw new Error('sem código');
  } catch {
    erroEntrada('erro_ligacao');
    return;
  } finally {
    botao.disabled = false;
  }
  mostrarCodigo(codigo.code, codigo.link, 'stremio');

  let cancelado = false;
  cancelarLink = () => { cancelado = true; };
  const limite = Date.now() + 5 * 60 * 1000;
  while (!cancelado && Date.now() < limite) {
    await esperar(2500);
    if (cancelado) return;
    try {
      const r = await fetch(`${LINK}read?type=Read&code=${encodeURIComponent(codigo.code)}`).then((x) => x.json());
      // Enquanto ninguém confirma, o Stremio responde com um erro; é só esperar.
      if (r.result?.authKey) return entrou(r.result.authKey);
    } catch { /* tenta outra vez daqui a pouco */ }
  }
  if (!cancelado) {
    mostrar('entrada');
    erroEntrada('erro_codigo');
  }
}

// Para onde vão o email e a palavra-passe: o Stremio ou o Nuvio.
let servicoDaSenha = 'stremio';
function escolherServico(servico) {
  servicoDaSenha = servico;
  for (const o of document.querySelectorAll('[data-servico]')) o.setAttribute('aria-pressed', String(o.dataset.servico === servico));
  $('#rotulo-email').dataset.app = servico;
  $('#rotulo-email').textContent = textosDe(servico).campo_email;
}
for (const b of document.querySelectorAll('[data-servico]')) {
  b.addEventListener('click', () => {
    escolherServico(b.dataset.servico);
    erroEntrada(null);
  });
}

async function entrarComPalavraPasse(evento) {
  evento.preventDefault();
  if (servicoDaSenha === 'nuvio') return entrarNoNuvioComSenha(evento.target);
  erroEntrada(null);
  const form = evento.target;
  const botao = form.querySelector('button[type="submit"]');
  botao.disabled = true;
  try {
    const r = await stremio('login', {
      type: 'Login', email: form.email.value.trim(), password: form.password.value, facebook: false,
    });
    form.reset();
    await entrou(r.authKey, r.user);
  } catch (e) {
    erroEntrada(e.doStremio ? 'erro_senha' : 'erro_ligacao');
  } finally {
    botao.disabled = false;
  }
}

async function entrou(authKey, utilizador) {
  if (!utilizador) {
    try { utilizador = await stremio('getUser', { type: 'GetUser', authKey }); } catch { /* o nome é só simpatia */ }
  }
  const nome = (utilizador?.fullname || '').trim().split(/\s+/)[0] || '';
  contas.stremio = { authKey, nome };
  guardado.apagar(CHAVE_VISTA); // com uma conta acabada de juntar, mostra as duas
  guardarContas();
  if (location.pathname !== '/' || location.search) history.replaceState(null, '', '/');
  await carregarContas();
}

// O último histórico lido de cada conta, para trocar de vista sem o ler outra vez.
let leituras = {};

// Lê o histórico das contas deste navegador (as que a vista mostra) e desenha.
// daMemoria: usa o que já foi lido (ao trocar de vista).
async function carregarContas(daMemoria = false) {
  fecharPartilhada();
  estado = { modo: modoDasContas(), cfg: null };
  if (!daMemoria) leituras = {};
  if (!estado.modo) {
    mostrar('entrada');
    return;
  }
  if (leNuvio() && contas.nuvio.perfil == null) {
    await escolherPerfil();
    return;
  }
  mostrar('carregar');
  progresso(0.02, t.a_ler);
  if (leStremio() && !leituras.stremio) {
    progresso(0.02, textosDe('stremio').a_ler);
    try {
      const itens = await stremio('datastoreGet', { authKey: contas.stremio.authKey, collection: 'libraryItem', ids: [], all: true });
      leituras.stremio = { ...lerBiblioteca(itens), series: await lerSeries(itens) };
    } catch (e) {
      falhaStremio(e);
      return;
    }
  }
  if (leNuvio() && !leituras.nuvio) {
    progresso(0.02, textosDe('nuvio').a_ler);
    try {
      const historico = await comNuvio((acesso) => nuvio.historico(acesso, contas.nuvio.perfil));
      leituras.nuvio = { ...lerBiblioteca(nuvio.bibliotecaDoNuvio(historico)), series: lerSeriesComDatas(nuvio.seriesDoNuvio(historico)) };
    } catch (e) {
      falhaNuvio(e);
      return;
    }
  }
  await construir(estado.modo === 'juntos' ? juntarContas(leituras) : leituras[contaAberta()]);
}

// Sessão do Stremio recusada: sai dela (a do Nuvio, se houver, fica). Outros erros: pede para recarregar.
function falhaStremio(e) {
  if (e.doStremio) {
    contas.stremio = null;
    guardarContas();
  }
  estado = { modo: null, cfg: null };
  mostrar('entrada');
  erroEntrada(e.doStremio ? 'erro_sessao' : 'erro_recarregar', 'stremio');
}

// A biblioteca vem do servidor da extensão (exemplo, ou aberto a partir do Stremio).
async function carregarDoServidor(cfg) {
  mostrar('carregar');
  progresso(0.02, eDemo(cfg) ? t.a_preparar : t.a_ler);
  try {
    const r = await fetch(`/${encodeURIComponent(cfg)}/biblioteca.json`);
    if (!r.ok) throw Object.assign(new Error(String(r.status)), { estado: r.status });
    const { itens, lingua } = await r.json();
    // Aberto a partir do Stremio sem língua escolhida neste navegador: a da extensão.
    if (lingua && !linguaEscolhida && !eDemo(cfg) && lingua !== t.lingua) {
      base = textos(lingua);
      aplicarTextos();
    }
    await construir({ ...lerBiblioteca(itens), series: await lerSeries(itens) });
  } catch (e) {
    estado = { modo: null, cfg: null };
    history.replaceState(null, '', '/');
    mostrar('entrada');
    erroEntrada(e.estado === 401 || e.estado === 404 ? 'erro_link' : 'erro_historico');
  }
}

// ——— Nuvio ———
//
// A sessão fica neste navegador (contas.nuvio). A chave de acesso dura pouco;
// quando acaba, troca-se a de renovar por um par novo.

let renovacao = null;
async function acessoNuvio(forcar = false) {
  const s = contas.nuvio;
  if (forcar || Date.now() > s.expira - 60 * 1000) {
    renovacao ??= nuvio.renovarSessao(s.renovar)
      .then((nova) => {
        Object.assign(s, nova);
        if (contas.nuvio === s) guardarContas();
      })
      .catch((e) => { throw Object.assign(e, { sessaoAcabou: !!e.doNuvio }); })
      .finally(() => { renovacao = null; });
    await renovacao;
  }
  return s.acesso;
}

// Um pedido ao Nuvio; se a chave de acesso já não servir, renova e tenta outra vez.
async function comNuvio(fazer) {
  try {
    return await fazer(await acessoNuvio());
  } catch (e) {
    if (e.estado !== 401 || e.sessaoAcabou) throw e;
    return fazer(await acessoNuvio(true));
  }
}

// Sessão terminada (ou recusada): sai dela (a do Stremio, se houver, fica) e
// volta à entrada. Outros erros: pede para recarregar.
function falhaNuvio(e) {
  const acabou = e?.sessaoAcabou || e?.estado === 401 || e?.estado === 403;
  if (acabou) {
    contas.nuvio = null;
    guardarContas();
  }
  estado = { modo: null, cfg: null };
  mostrar('entrada');
  erroEntrada(acabou ? 'erro_sessao' : 'erro_recarregar', 'nuvio');
}

async function entrarNoNuvio() {
  erroEntrada(null);
  const botao = $('#entrar-nuvio');
  botao.disabled = true;
  let pedido;
  try {
    pedido = await nuvio.pedirCodigo(t.titulo);
  } catch {
    erroEntrada('erro_ligacao', 'nuvio');
    return;
  } finally {
    botao.disabled = false;
  }
  mostrarCodigo(pedido.codigo, pedido.link, 'nuvio');

  let cancelado = false;
  cancelarLink = () => { cancelado = true; };
  const limite = Date.now() + 5 * 60 * 1000;
  while (!cancelado && Date.now() < limite) {
    await esperar(pedido.intervalo);
    if (cancelado) return;
    let situacao;
    try {
      situacao = await nuvio.estadoDoCodigo(pedido);
    } catch { continue; } // tenta outra vez daqui a pouco
    if (situacao === 'pending') continue;
    if (situacao !== 'approved') break; // expirado ou cancelado
    let sessao;
    try {
      sessao = await nuvio.sessaoDoCodigo(pedido);
    } catch {
      mostrar('entrada');
      erroEntrada('erro_ligacao', 'nuvio');
      return;
    }
    return entrouNoNuvio(sessao);
  }
  if (!cancelado) {
    mostrar('entrada');
    erroEntrada('erro_codigo', 'nuvio');
  }
}

async function entrarNoNuvioComSenha(form) {
  erroEntrada(null);
  const botao = form.querySelector('button[type="submit"]');
  botao.disabled = true;
  let sessao;
  try {
    sessao = await nuvio.entrarComSenha(form.email.value.trim(), form.password.value);
  } catch (e) {
    // 400: email ou palavra-passe errados (o Supabase não distingue os dois).
    erroEntrada(e.doNuvio && [400, 401, 422].includes(e.estado) ? 'erro_senha' : 'erro_ligacao', 'nuvio');
    return;
  } finally {
    botao.disabled = false;
  }
  form.reset();
  await entrouNoNuvio(sessao);
}

async function entrouNoNuvio(sessao) {
  contas.nuvio = { conta: 'nuvio', ...sessao, perfil: null, nome: '', perfis: 0 };
  guardado.apagar(CHAVE_VISTA); // com uma conta acabada de juntar, mostra as duas
  guardarContas();
  if (location.pathname !== '/' || location.search) history.replaceState(null, '', '/');
  await escolherPerfil();
}

// Cada perfil tem o seu histórico. Com um só (e sem PIN), entra logo nele.
let perfisDaConta = [];
let perfilComPin = null;
let ultimoErroPerfil = null;

async function escolherPerfil(entrarSeSoUm = true) {
  mostrar('carregar');
  progresso(0.02, textosDe('nuvio').a_ler);
  let lista;
  try {
    lista = await comNuvio((acesso) => nuvio.perfis(acesso));
  } catch (e) {
    falhaNuvio(e);
    return;
  }
  // Uma conta acabada de criar ainda não tem perfis guardados: usa o primeiro.
  perfisDaConta = lista.length ? lista : [{ id: 1, nome: '', cor: null, pin: false }];
  contas.nuvio.perfis = perfisDaConta.length;
  guardarContas();
  if (entrarSeSoUm && perfisDaConta.length === 1 && !perfisDaConta[0].pin) {
    await abrirPerfil(perfisDaConta[0]);
    return;
  }
  mostrar('entrada');
  $('#caixa-entrar').hidden = true;
  $('#caixa-perfil').hidden = false;
  $('#form-pin').hidden = true;
  perfilComPin = null;
  erroPerfil(null);
  const cor = (c) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : 'var(--destaque)');
  $('#perfis').innerHTML = perfisDaConta.map((p, i) => `<button type="button" class="perfil" data-i="${i}" aria-pressed="false">
      <span class="avatar" style="background:${cor(p.cor)}" aria-hidden="true">${esc((p.nome || String(p.id)).charAt(0).toUpperCase())}</span>
      <span class="nome">${esc(p.nome || `#${p.id}`)}</span>${p.pin ? '<span class="pin">PIN</span>' : ''}</button>`).join('');
  for (const b of $('#perfis').querySelectorAll('.perfil')) {
    b.addEventListener('click', () => {
      const p = perfisDaConta[Number(b.dataset.i)];
      for (const o of $('#perfis').querySelectorAll('.perfil')) o.setAttribute('aria-pressed', String(o === b));
      erroPerfil(null);
      if (!p.pin) {
        abrirPerfil(p);
        return;
      }
      perfilComPin = p;
      $('#form-pin').hidden = false;
      $('#form-pin').pin.value = '';
      $('#form-pin').pin.focus();
    });
  }
  $('#perfis .perfil')?.focus();
}

function erroPerfil(chave) {
  ultimoErroPerfil = chave || null;
  const el = $('#erro-perfil');
  el.textContent = chave ? textosDe('nuvio')[chave] : '';
  el.hidden = !chave;
}

$('#form-pin').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const form = evento.target;
  const botao = form.querySelector('button[type="submit"]');
  botao.disabled = true;
  let r;
  try {
    r = await comNuvio((acesso) => nuvio.confirmarPin(acesso, perfilComPin.id, form.pin.value));
  } catch (e) {
    // Demasiadas tentativas: o Nuvio responde com um erro em vez de "errado".
    erroPerfil(e.doNuvio && !e.sessaoAcabou ? 'erro_pin_espera' : 'erro_ligacao');
    return;
  } finally {
    botao.disabled = false;
  }
  if (!r.certo) {
    erroPerfil(r.esperar > 0 ? 'erro_pin_espera' : 'erro_pin');
    form.pin.select();
    return;
  }
  form.reset();
  await abrirPerfil(perfilComPin);
});

async function abrirPerfil(p) {
  contas.nuvio.perfil = p.id;
  contas.nuvio.nome = (p.nome || '').split(/\s+/)[0] || '';
  guardarContas();
  await carregarContas();
}

// Ao sair, a sessão termina também no Nuvio (sem esperar pela resposta).
async function terminarNuvio(s) {
  try {
    const acesso = Date.now() < s.expira - 30 * 1000 ? s.acesso : (await nuvio.renovarSessao(s.renovar)).acesso;
    await nuvio.terminarSessao(acesso);
  } catch { /* fica a expirar sozinha */ }
}

// ——— Cinemeta: géneros, realizadores, notas… ———

// { id: { …resumirMeta, w: o ano da Wikidata (nos filmes), t: o dia em que se leu } }.
// Fica neste navegador, para não se pedir tudo outra vez em cada visita.
let metasGuardadas = null;
const asMetas = () => (metasGuardadas ??= guardado.ler(CHAVE_METAS) || {});
const hoje = () => Math.floor(Date.now() / 86400000);
// As notas, os episódios e o que ainda falta mudam com o tempo: passado um mês, um
// título volta a ler-se, já com o painel à vista, e serve para a próxima visita.
const VALIDADE = 30;
const MAX_RENOVAR = 150;

const tiposDe = (titulos) => new Map(titulos.filter((x) => /^tt\d+$/.test(x.id)).map((x) => [x.id, x.tipo || 'movie']));

async function buscarMetas(fila, tipos, aoLer = () => {}) {
  const metas = asMetas();
  const trabalhador = async () => {
    while (fila.length) {
      const id = fila.shift();
      try {
        const r = await fetch(`${CINEMETA}${tipos.get(id)}/${id}.json`);
        if (r.ok || r.status === 404) {
          const nova = r.ok ? resumirMeta((await r.json()).meta) : {};
          // Um título que deixou de vir não apaga o que já se sabia dele.
          metas[id] = { ...(nova.n ? nova : metas[id]), w: metas[id]?.w, t: hoje() };
        }
      } catch { /* fica para a próxima visita */ }
      aoLer();
    }
  };
  await Promise.all(Array.from({ length: Math.min(12, fila.length) }, trabalhador));
}

const semAno = (tipos) => [...tipos].filter(([id, tipo]) => tipo === 'movie' && asMetas()[id]?.w === undefined).map(([id]) => id);
function guardarAnos(anos) {
  for (const [id, ano] of Object.entries(anos)) if (asMetas()[id]) asMetas()[id].w = ano;
}

async function detalhes(titulos) {
  const metas = asMetas();
  const tipos = tiposDe(titulos);
  const fila = [...tipos.keys()].filter((id) => !(id in metas));
  const total = fila.length;
  if (!total) return metas;
  const series = fila.filter((id) => tipos.get(id) === 'series').length;
  let feitos = 0;
  progresso(0.05, t.a_juntar(eTambem(total - series && t.filmes(total - series), series && t.series(series))), t.x_de_y(0, t.numero(total)));
  const anos = anosDeEstreia(semAno(tipos));
  await buscarMetas(fila, tipos, () => {
    feitos += 1;
    progresso(0.05 + 0.93 * (feitos / total), null, t.x_de_y(t.numero(feitos), t.numero(total)));
    if (feitos % 100 === 0) guardado.escrever(CHAVE_METAS, metas);
  });
  guardarAnos(await anos);
  guardado.escrever(CHAVE_METAS, metas);
  return metas;
}

async function renovarDetalhes({ vistos, porAcabar, series }) {
  const metas = asMetas();
  const tipos = tiposDe([...vistos, ...porAcabar, ...series]);
  const velhos = [...tipos.keys()].filter((id) => metas[id] && !(metas[id].t > hoje() - VALIDADE)).sort((a, b) => (metas[a].t || 0) - (metas[b].t || 0));
  const faltaAno = semAno(tipos);
  if (!velhos.length && !faltaAno.length) return;
  const anos = anosDeEstreia(faltaAno).then((lidos) => {
    guardarAnos(lidos);
    // Os que não chegaram a tempo do primeiro desenho acertam-se já.
    const mudou = Object.entries(lidos).some(([id, ano]) => ano && !(metas[id]?.a <= ano));
    if (mudou && ultimoLido?.vistos === vistos && !$('#vista-painel').hidden && !document.querySelector('dialog[open]')) contar();
  });
  await Promise.all([buscarMetas(velhos.slice(0, MAX_RENOVAR), tipos), anos]);
  guardado.escrever(CHAVE_METAS, metas);
}

// lido: { vistos, porAcabar, series }, de lerBiblioteca e lerSeries, ou de juntarContas.
let ultimoLido = null;
let ultimasMetas = {};
async function construir(lido) {
  const { vistos, porAcabar, series } = lido;
  const metas = await detalhes([...vistos, ...porAcabar, ...series]);
  for (const f of porAcabar) {
    // O progresso do Nuvio não traz o nome do filme: vem do Cinemeta.
    if (metas[f.id]?.n && /^tt\d+$/.test(f.nome)) f.nome = metas[f.id].n;
  }
  ultimoLido = lido;
  ultimasMetas = metas;
  progresso(1);
  contar();
  mostrar('painel');
  renovarDetalhes(lido);
}

// As vezes de cada filme e os episódios das séries marcadas por inteiro (com o que o
// Cinemeta sabe deles), o resumo e o desenho.
function contar() {
  const { vistos, porAcabar, series } = ultimoLido;
  // Numa página partilhada, já vêm contados.
  if (!partilhada) {
    acertarVezes(vistos, ultimasMetas);
    acertarEpisodios(series, ultimasMetas);
  }
  const r = resumoCompleto(vistos, ultimasMetas, { fuso: FUSO, agora: agoraMs() });
  const rs = resumoSeries(series, ultimasMetas);
  const rg = resumoGeral(vistos, rs.lista, { fuso: FUSO, agora: agoraMs() });
  desenhar(r, vistos, porAcabar, rs, rg);
  ultimoDesenho = [r, vistos, porAcabar, rs, rg];
}

// ——— Gráficos ———

const dica = $('#dica');

function ligarDicas(alvo, seletorMarca, conteudo) {
  for (const el of alvo.querySelectorAll(seletorMarca)) {
    const abrir = () => {
      const d = conteudo(Number(el.dataset.i));
      dica.innerHTML = `<strong>${esc(d.titulo)}</strong>${d.detalhe || ''}`;
      dica.hidden = false;
      const marca = (el.querySelector('i') || el).getBoundingClientRect();
      const caixa = dica.getBoundingClientRect();
      const x = Math.min(Math.max(8, marca.left + marca.width / 2 - caixa.width / 2), innerWidth - caixa.width - 8);
      let y = marca.top - caixa.height - 10;
      if (y < 8) y = marca.bottom + 10;
      dica.style.left = `${x}px`;
      dica.style.top = `${y}px`;
    };
    const fechar = () => { dica.hidden = true; };
    el.addEventListener('mouseenter', abrir);
    el.addEventListener('focus', abrir);
    el.addEventListener('mouseleave', fechar);
    el.addEventListener('blur', fechar);
  }
}
addEventListener('scroll', () => { dica.hidden = true; }, { passive: true });

// Marcas "redondas" no eixo vertical: 0, 2, 4, 6 ou 0, 10, 20…
function escala(max) {
  if (max <= 0) return { passo: 1, topo: 1 };
  const bruto = max / 3;
  const pot = 10 ** Math.floor(Math.log10(bruto));
  const passo = Math.max(1, Math.ceil([1, 2, 2.5, 5, 10].map((m) => m * pot).find((p) => p >= bruto)));
  return { passo, topo: Math.ceil(max / passo) * passo };
}

const eSerie = (x) => x.tipo === 'series';

// "a e b", ou só o que houver dos dois.
const eTambem = (a, b) => (a && b ? t.e_tambem(a, b) : a || b || '');

// "57 filmes e 2 séries" (ou só uns dos dois).
function contagem(titulos) {
  const series = titulos.filter(eSerie).length;
  const filmes = titulos.length - series;
  return eTambem((filmes || !series) && t.filmes(filmes), series && t.series(series));
}

// "Filmes", "Séries" ou "Filmes e séries": o que há mesmo nestes títulos.
const tipoDe = (titulos) => {
  const series = titulos.some(eSerie);
  const filmes = titulos.some((x) => !eSerie(x));
  return { series, filmes, texto: series && filmes ? t.tag_ambos : series ? t.tag_series : t.tag_filmes };
};

// A etiqueta ao lado do título de um cartão, a dizer do que tratam os números.
function etiquetar(cartao, titulos) {
  const { series, filmes, texto } = tipoDe(titulos);
  const el = $(`#tag-${cartao}`);
  el.hidden = !titulos.length;
  el.innerHTML = `${filmes ? '<i class="de-filmes"></i>' : ''}${series ? '<i class="de-series"></i>' : ''}${esc(texto)}`;
}

// Nomes de alguns títulos para a dica, e o convite a clicar.
function detalheDica(titulos, max = 5) {
  const nomes = titulos.map((f) => f.nome);
  return `${esc(contagem(titulos))}${nomes.length
    ? `<br>${esc(nomes.slice(0, max).join(', '))}${nomes.length > max ? esc(t.e_mais(nomes.length - max)) : ''}
       <br><em>${esc(t.dica_clicar)}</em>`
    : ''}`;
}

const semDados = () => `<p class="mudo pequeno">${esc(t.sem_dados)}</p>`;

// Barras com títulos são botões: clicar (ou Enter/Espaço) abre a página com
// todos os filmes e séries dessa barra.
const atributosMarca = (d) => (d.titulos.length ? 'role="button" tabindex="0"' : 'role="img" tabindex="0"');

function ligarCliques(alvo, seletorMarca, dados, contexto) {
  for (const el of alvo.querySelectorAll(seletorMarca)) {
    const d = dados[Number(el.dataset.i)];
    if (!d.titulos.length) continue;
    const abrir = () => { dica.hidden = true; abrirPagina(d.titulo, contexto, d.titulos, d.papel); };
    el.addEventListener('click', abrir);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); }
    });
  }
}

// dados: [{ x, titulo, titulos }]; a altura é o número de títulos.
function colunas(alvo, dados, contexto) {
  for (const d of dados) d.valor = d.titulos.length;
  const max = Math.max(0, ...dados.map((d) => d.valor));
  const { passo, topo } = escala(max);
  const marcas = [];
  for (let v = 0; v <= topo; v += passo) marcas.push(v);
  const iMax = dados.findIndex((d) => d.valor === max);
  const pct = (v) => `${(v / topo) * 100}%`;
  alvo.innerHTML = `<div class="colunas">
    <div class="eixo-y" aria-hidden="true">${marcas.map((v) => `<span style="bottom:${pct(v)}">${t.numero(v)}</span>`).join('')}</div>
    <div class="area">
      ${marcas.slice(1).map((v) => `<div class="guia" style="bottom:${pct(v)}"></div>`).join('')}
      <div class="barras">${dados.map((d, i) => `<div ${atributosMarca(d)} class="barra${d.titulos.length ? ' clicavel' : ''}" data-i="${i}"
        aria-label="${esc(`${d.titulo}: ${contagem(d.titulos)}`)}"><i style="height:${pct(d.valor)}"></i>${
        i === iMax && max > 0 ? `<b style="bottom:${pct(max)}">${t.numero(max)}</b>` : ''}</div>`).join('')}</div>
    </div>
    <div class="eixo-x" aria-hidden="true">${dados.map((d) => `<span>${esc(d.x)}</span>`).join('')}</div>
  </div>`;
  ligarDicas(alvo, '.barra', (i) => ({ titulo: dados[i].titulo, detalhe: detalheDica(dados[i].titulos) }));
  ligarCliques(alvo, '.barra', dados, contexto);
}

// dados: [{ nome, titulos, papel? }]; com `papel` ('realizador' ou 'ator') é uma
// pessoa, e a linha leva a cara dela.
function linhas(alvo, dados, contexto) {
  if (!dados.length) {
    alvo.innerHTML = semDados();
    return;
  }
  for (const d of dados) { d.titulo = d.nome; d.valor = d.titulos.length; }
  const max = Math.max(1, ...dados.map((d) => d.valor));
  alvo.innerHTML = `<div class="linhas">${dados.map((d, i) => `<div ${atributosMarca(d)} class="linha${d.papel ? ' pessoa' : ''}${d.titulos.length ? ' clicavel' : ''}" data-i="${i}"
      aria-label="${esc(`${d.nome}: ${contagem(d.titulos)}`)}">
      ${d.papel ? cara(d.nome, d.papel) : ''}<span class="nome">${esc(d.nome)}</span>
      <span class="pista"><i style="width:calc(${d.valor / max} * (100% - 3em))"></i><b>${t.numero(d.valor)}</b></span>
    </div>`).join('')}</div>`;
  ligarDicas(alvo, '.linha', (i) => ({ titulo: dados[i].nome, detalhe: detalheDica(dados[i].titulos) }));
  ligarCliques(alvo, '.linha', dados, contexto);
}

// ——— As caras e os perfis (pessoas.js) ———

const pessoasGuardadas = guardado.ler(CHAVE_PESSOAS) || {};

const iniciais = (nome) => {
  const nomes = nome.split(/\s+/).filter(Boolean);
  return [nomes[0], nomes.length > 1 && nomes[nomes.length - 1]].filter(Boolean).map((x) => [...x][0]).join('').toUpperCase();
};

// A fotografia por cima das iniciais, que ficam à vista enquanto não a há.
function cara(nome, papel) {
  const foto = perfilDaPessoa(pessoasGuardadas, nome, papel, t.lingua)?.foto;
  return `<span class="cara" data-nome="${esc(nome)}" data-papel="${papel}" aria-hidden="true">${esc(iniciais(nome))}${
    foto ? `<img src="${esc(foto)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span>`;
}

// Procura as pessoas que estão à vista e põe-lhes as caras. Sem rede, ou se a
// Wikipédia não responder, ficam as iniciais.
async function procurarCaras(pessoas) {
  try { await procurarPessoas(pessoas, t.lingua, pessoasGuardadas); } catch { /* fica o que já se sabe */ }
  guardado.escrever(CHAVE_PESSOAS, pessoasGuardadas);
  const procuradas = new Set(pessoas.map((p) => chavePessoa(p.nome, p.papel)));
  for (const el of document.querySelectorAll('.linha .cara')) {
    const { nome, papel } = el.dataset;
    if (procuradas.has(chavePessoa(nome, papel)) && !el.querySelector('img')) el.outerHTML = cara(nome, papel);
  }
  if (pessoaAberta && janelaFilmes.open) desenharPerfil(pessoaAberta);
}

let pessoaAberta = null; // a da página aberta: { nome, papel }
function desenharPerfil(pessoa) {
  pessoaAberta = pessoa;
  const perfil = pessoa && perfilDaPessoa(pessoasGuardadas, pessoa.nome, pessoa.papel, t.lingua);
  $('#pagina-cara').hidden = !pessoa;
  $('#pagina-cara').innerHTML = pessoa ? cara(pessoa.nome, pessoa.papel) : '';
  $('#pagina-perfil').hidden = !perfil;
  $('#pagina-perfil').innerHTML = perfil ? [
    perfil.descricao && `<span lang="${perfil.linguaDescricao}">${esc(perfil.descricao.charAt(0).toUpperCase() + perfil.descricao.slice(1))}</span>`,
    `<a href="${esc(perfil.pagina)}" target="_blank" rel="noopener noreferrer">${esc(t.pessoa_wiki)}</a>`,
    perfil.creditos && `<a href="${esc(perfil.creditos)}" target="_blank" rel="noopener noreferrer">${esc(t.pessoa_foto)}</a>`,
  ].filter(Boolean).join(' · ') : '';
}

// ——— A página com os filmes e as séries de uma barra, ou de uma pessoa ———

const janelaFilmes = $('#janela-filmes');
let paginaNoHistorico = false;

function abrirPagina(titulo, contexto, titulos, papel) {
  const ordenados = [...titulos].sort(maisRecente);
  $('#pagina-titulo').textContent = titulo.charAt(0).toUpperCase() + titulo.slice(1);
  desenharPerfil(papel ? { nome: titulo, papel } : null);
  $('#pagina-sub').textContent = `${contexto} · ${contagem(ordenados)}`;
  $('#pagina-filmes').innerHTML = ordenados.map(cartaoFilme).join('');
  if (!janelaFilmes.open) {
    document.documentElement.classList.add('pagina-aberta');
    janelaFilmes.showModal();
    // O botão "anterior" do navegador (ou do telemóvel) fecha a página.
    // Numa página partilhada, o que está depois do "#" são os dados: fica como está.
    history.pushState({ pagina: true }, '', partilhada ? location.href : '#filmes');
    paginaNoHistorico = true;
  }
  janelaFilmes.scrollTop = 0;
  $('#pagina-voltar').focus();
}

function fecharPagina() {
  if (paginaNoHistorico) {
    paginaNoHistorico = false;
    history.back(); // o popstate fecha a janela
  } else if (janelaFilmes.open) janelaFilmes.close();
}

$('#pagina-voltar').addEventListener('click', fecharPagina);
// Seja qual for a forma de fechar, o painel de fundo volta a deslocar-se.
janelaFilmes.addEventListener('close', () => document.documentElement.classList.remove('pagina-aberta'));
janelaFilmes.addEventListener('cancel', (e) => { e.preventDefault(); fecharPagina(); }); // tecla Esc
addEventListener('popstate', () => {
  paginaNoHistorico = false;
  if (janelaFilmes.open) janelaFilmes.close();
});

// ——— Desenhar o painel ———

let lista = { vistos: [], mostrados: 60 };
let listaSeries = { series: [], mostradas: 12 };
let retro = null; // a retrospetiva do ano, quando há
const nomeDaConta = () => partilhada?.nome || (leStremio() && contas.stremio?.nome) || (leNuvio() && contas.nuvio?.nome) || '';

// r: os filmes; rs: as séries; rg: as estatísticas gerais, com os dois juntos.
function desenhar(r, vistos, porAcabar, rs, rg) {
  $('#aviso-demo').hidden = estado.modo !== 'demo';
  $('#aviso-partilha').hidden = !partilhada;
  if (partilhada) $('#aviso-partilha-texto').innerHTML = t.part_aviso(esc(partilhada.nome), esc(t.dataLonga(partilhada.criado, FUSO)));

  // A retrospetiva do ano: de 1 de dezembro ao fim de janeiro, numa faixa no topo.
  const anoRetro = ANO_RETRO_PEDIDO ?? anoDaRetrospetiva(agoraMs(), FUSO);
  retro = anoRetro ? retrospetiva(vistos, anoRetro, { fuso: FUSO, series: rs.lista }) : null;
  const haRetro = !!(retro?.total || retro?.episodios);
  $('#faixa-retro').hidden = !haRetro;
  if (haRetro) {
    $('#faixa-ano').textContent = retro.ano;
    $('#faixa-sub').hidden = !retro.perfil; // com menos de 3 filmes no ano, não há perfil para descobrir
  }

  // Os números grandes: os filmes e, ao lado, os episódios de séries
  const nome = nomeDaConta();
  $('#ola').textContent = partilhada ? t.part_ola(nome) : nome ? t.ola(nome) : t.ja_viste;
  $('#total').innerHTML = [[r.total, t.filme_palavra(r.total)], rs.episodios && [rs.episodios, t.episodio_palavra(rs.episodios)]].filter(Boolean)
    .map(([n, palavra]) => `<span>${t.numero(n)}<small>${esc(palavra)}</small></span>`).join(' ');
  const emHoras = (minutos) => Math.round(minutos / 60);
  const horas = emHoras(r.minutosVistos) + emHoras(rs.minutos); // a soma das duas que se veem na frase
  const desde = Math.min(r.desde || Infinity, rs.desde || Infinity);
  const inicio = Number.isFinite(desde) ? partes(desde, FUSO) : null;
  $('#frase').textContent = r.total || rs.episodios
    ? [inicio && t.desde(t.meses[inicio.mes - 1], inicio.ano),
      eTambem(emHoras(r.minutosVistos) && t.horas_cinema(t.numero(emHoras(r.minutosVistos))), emHoras(rs.minutos) && t.horas_series(t.numero(emHoras(rs.minutos)))),
      rg.notaMedia && t.nota_media_frase(t.decimal(rg.notaMedia))].filter(Boolean).join(' · ')
    : t.sem_filmes;

  // Os quadradinhos, com os filmes e as séries. O Nuvio não guarda o tempo a dar
  // nem quantas vezes se viu cada título: só com ele, esses dois ficam de fora
  // (juntos, são os do Stremio). Juntos, o da nota (que já está na frase) dá lugar
  // a quantos títulos estão nas duas contas.
  const comReproducao = origem() !== 'nuvio';
  const juntos = origem() === 'juntos';
  const { titulos } = rg;
  const nas = (conta) => titulos.filter((f) => f.em?.length === 1 && f.em[0] === conta).length;
  const tempoReal = r.tempoReal + rs.tempoReal;
  const titulosPor = (chave) => {
    const m = new Map();
    for (const f of titulos) {
      if (!f.quando) continue;
      const k = chave(partes(f.quando, FUSO));
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(f);
    }
    return m;
  };
  const titulosDe = (campo) => {
    const m = new Map();
    for (const f of titulos) for (const v of f[campo]) { if (!m.has(v)) m.set(v, []); m.get(v).push(f); }
    return m;
  };
  const porAno = titulosPor((p) => p.ano);
  const porGenero = titulosDe('generos');
  const porRealizador = titulosDe('realizadores');
  const porAtor = titulosDe('elenco');
  const porPais = titulosDe('paises');
  const porDecada = new Map(rg.decadas.map(([d]) => [d, titulos.filter((f) => f.ano && Math.floor(f.ano / 10) * 10 === d)]));
  const decadaFavorita = rg.decadas.length ? [...rg.decadas].sort((a, b) => b[1] - a[1])[0][0] : null;
  const tiles = [
    [t.t_horas, t.numero(horas), horas >= 36 ? t.t_dias_seguidos(t.numero(horas / 24)) : t.t_duracao],
    comReproducao && tempoReal && [t.t_tempo, `${t.numero(horasDe(tempoReal))} h`, t.t_tempo_nota],
    rs.total && [t.t_series, t.numero(rs.total), t.episodios(rs.episodios)],
    [t.t_ano(rg.anoAtual), contagem(porAno.get(rg.anoAtual) || []), t.t_ano_nota(contagem(porAno.get(rg.anoAtual - 1) || []), rg.anoAtual - 1), true],
    comReproducao && [t.t_revistos, contagem(titulos.filter((x) => x.vezes > 1)), t.t_revistos_nota, true],
    juntos && [t.t_nos_dois, contagem(titulos.filter((x) => x.em?.length > 1)),
      t.t_nos_dois_nota(t.numero(nas('stremio')), t.numero(nas('nuvio'))), true],
    !juntos && rg.notaMedia && [t.t_nota, t.decimal(rg.notaMedia), tipoDe(titulos.filter((x) => x.nota)).texto],
    rg.generos[0] && [t.t_genero, t.genero(rg.generos[0][0]), contagem(porGenero.get(rg.generos[0][0])), true],
    decadaFavorita && [t.t_decada, t.decada(decadaFavorita), contagem(porDecada.get(decadaFavorita)), true],
    rg.realizadores[0] && [t.t_realizador, rg.realizadores[0][0], contagem(porRealizador.get(rg.realizadores[0][0])), true],
  ].filter(Boolean);
  $('#mosaico').innerHTML = tiles.map(([rotulo, valor, nota, texto]) => `<div class="tile">
    <div class="rotulo">${esc(rotulo)}</div><div class="valor${texto ? ' texto' : ''}">${esc(valor)}</div>
    <div class="nota">${esc(nota)}</div></div>`).join('');

  // Ao longo do tempo
  const porMes = titulosPor((p) => `${p.ano}-${String(p.mes).padStart(2, '0')}`);
  const agora = partes(agoraMs(), FUSO);
  const tempo = {
    mes: () => {
      const dados = [];
      for (let i = 23; i >= 0; i--) {
        const total = agora.ano * 12 + (agora.mes - 1) - i;
        const ano = Math.floor(total / 12);
        const mes = (total % 12) + 1;
        const k = `${ano}-${String(mes).padStart(2, '0')}`;
        dados.push({
          x: mes === 1 ? String(ano) : mes % 3 === 1 ? t.mesesCurtos[mes - 1] : '',
          titulo: t.mesAno(k), titulos: porMes.get(k) || [],
        });
      }
      colunas($('#g-tempo'), dados, t.g_tempo);
    },
    ano: () => {
      const anos = [...rg.porAno.keys()];
      const dados = [];
      if (anos.length) for (let a = anos[0]; a <= agora.ano; a++) dados.push({ x: String(a), titulo: String(a), titulos: porAno.get(a) || [] });
      colunas($('#g-tempo'), dados, t.g_tempo);
    },
  };
  for (const b of document.querySelectorAll('[data-tempo]')) {
    b.onclick = () => {
      for (const o of document.querySelectorAll('[data-tempo]')) o.setAttribute('aria-pressed', String(o === b));
      tempo[b.dataset.tempo]();
    };
  }
  tempo[document.querySelector('[data-tempo][aria-pressed="true"]').dataset.tempo]();

  // As séries, da que tem mais episódios vistos para a que tem menos
  if (listaSeries.series !== rs.lista) listaSeries = { series: rs.lista, mostradas: 12 };
  $('#cartao-series').hidden = !rs.total;
  $('#t-series').textContent = `${t.episodios(rs.episodios)} · ${t.series(rs.total)}`;
  desenharSeries();

  // Géneros e décadas
  linhas($('#g-generos'), rg.generos.slice(0, 10).map(([g]) => ({ nome: t.genero(g), titulos: porGenero.get(g) })), t.g_generos);
  if (rg.decadas.length) {
    const dados = [];
    for (let d = rg.decadas[0][0]; d <= rg.decadas[rg.decadas.length - 1][0]; d += 10) {
      dados.push({ x: String(d), titulo: t.decada(d), titulos: porDecada.get(d) || [] });
    }
    colunas($('#g-decadas'), dados, t.g_decadas);
  } else $('#g-decadas').innerHTML = semDados();

  // Dias e horas
  const comData = titulos.filter((f) => f.quando);
  const semData = titulos.filter((f) => !f.quando);
  const porDia = titulosPor((p) => p.semana);
  colunas($('#g-dias'), t.diasCurtos.map((d, i) => ({ x: d, titulo: t.dias[i], titulos: porDia.get(i) || [] })), t.g_dias);
  const avisoData = semData.length ? t.sem_data_aviso(contagem(semData), semData.length) : '';
  $('#t-tempo').textContent = t.sub_tempo + avisoData;
  $('#t-dias').textContent = (comData.length ? t.ves_mais(t.noDia(rg.diaFavorito)) : '') + avisoData;
  const porHora = titulosPor((p) => p.hora);
  colunas($('#g-horas'), rg.porHora.map((_, h) => ({ x: h % 3 === 0 ? t.hora(h) : '', titulo: t.das_as(h, (h + 1) % 24), titulos: porHora.get(h) || [] })), t.g_horas);
  $('#t-horas').textContent = (comData.length ? t.sub_horas(t.periodo(rg.horaFavorita)) : '') + avisoData;

  // Realizadores, atores, países
  const realizadores = rg.realizadores.slice(0, 8).map(([nome]) => ({ nome, papel: 'realizador', titulos: porRealizador.get(nome) }));
  const atores = rg.atores.slice(0, 8).map(([nome]) => ({ nome, papel: 'ator', titulos: porAtor.get(nome) }));
  linhas($('#g-realizadores'), realizadores, t.g_realizadores);
  linhas($('#g-atores'), atores, t.g_atores);
  linhas($('#g-paises'), rg.paises.slice(0, 12).map(([n]) => ({ nome: t.pais(n), titulos: porPais.get(n) })), t.g_paises);
  procurarCaras([...realizadores, ...atores]);

  // Do que trata cada cartão
  for (const cartao of ['tempo', 'dias', 'horas']) etiquetar(cartao, comData);
  etiquetar('generos', titulos.filter((x) => x.generos.length));
  etiquetar('decadas', titulos.filter((x) => x.ano));
  etiquetar('realizadores', titulos.filter((x) => x.realizadores.length));
  etiquetar('atores', titulos.filter((x) => x.elenco.length));
  etiquetar('paises', titulos.filter((x) => x.paises.length));
  etiquetar('meio', porAcabar);
  for (const cartao of ['cinema', 'lista']) etiquetar(cartao, vistos);
  etiquetar('series', rs.lista);

  // Cinema: só filmes. O mais visto só existe se algum foi visto mais do que uma vez.
  const maisRevisto = r.maisRevistos[0];
  const destaques = [
    maisRevisto && [t.d_revisto, maisRevisto, t.visto_vezes(t.vezes(maisRevisto.vezes))],
    r.melhores[0] && [t.d_melhor, r.melhores[0], t.no_imdb(t.decimal(r.melhores[0].nota))],
    r.piores[0] && r.piores[0] !== r.melhores[0] && [t.d_pior, r.piores[0], t.no_imdb(t.decimal(r.piores[0].nota))],
    r.maisLongo && [t.d_longo, r.maisLongo, duracao(r.maisLongo.minutos)],
    r.maisCurto && r.maisCurto !== r.maisLongo && [t.d_curto, r.maisCurto, duracao(r.maisCurto.minutos)],
    r.maisAntigo && [t.d_antigo, r.maisAntigo, t.estreou(r.maisAntigo.ano)],
  ].filter(Boolean);
  $('#destaques').innerHTML = destaques.map(([etiqueta, f, det]) => `<a class="destaque" href="${linkFilme(f)}" title="${esc(textoDaApp(f, 'abrir_stremio'))}">
      <span class="etiqueta">${esc(etiqueta)}</span>${capa(f)}
      <span class="titulo">${esc(f.nome)}</span><span class="det">${esc(det)}</span></a>`).join('')
    || semDados();

  // A meio
  $('#cartao-meio').hidden = !porAcabar.length;
  $('#meio').innerHTML = porAcabar.slice(0, 12).map((f) => {
    const visto = t.pct_visto(Math.round(f.progresso * 100));
    return `<a class="filme" href="${linkFilme(f)}" title="${esc(textoDaApp(f, 'continuar_stremio'))}">
      ${capa(f, `<span class="meio" aria-label="${esc(visto)}"><i style="width:${f.progresso * 100}%"></i></span>`)}
      <span class="titulo">${esc(f.nome)}</span><span class="det">${esc(visto)}</span></a>`;
  }).join('');

  // A lista toda (mantém os filtros escolhidos se a língua mudar)
  const generoAntes = $('#filtro-genero').value;
  const anoAntes = $('#filtro-ano').value;
  const mesmaLista = lista.vistos === vistos;
  lista = { vistos, mostrados: mesmaLista ? lista.mostrados : 60 };
  $('#filtro-genero').innerHTML = `<option value="">${esc(t.todos_generos)}</option>`
    + r.generos.map(([g, n]) => `<option value="${esc(g)}">${esc(t.genero(g))} (${n})</option>`).join('');
  const anos = [...r.porAno].sort((a, b) => b[0] - a[0]);
  $('#filtro-ano').innerHTML = `<option value="">${esc(t.qualquer_ano)}</option>`
    + anos.map(([a, n]) => `<option value="${a}">${esc(t.vistos_em(a, n))}</option>`).join('')
    + (r.semData ? `<option value="sem">${esc(t.sem_data_certa(r.semData))}</option>` : '');
  if (mesmaLista) {
    $('#filtro-genero').value = generoAntes;
    $('#filtro-ano').value = anoAntes;
  }
  desenharLista();
}

// Cada filme abre na aplicação onde foi visto: com as duas contas, a da vez mais
// recente (f.app, de juntarContas); com uma, a dessa conta.
// O id é o do catálogo de onde foi visto (f.idApp), quando não é o do IMDb.
const appDe = (f) => f.app || contaAberta();
const linkFilme = (f) => {
  const id = encodeURIComponent(f.idApp || f.id);
  if (appDe(f) === 'nuvio') return `nuvio://meta?type=${f.tipo || 'movie'}&id=${id}`;
  return f.tipo === 'series' ? `stremio:///detail/series/${id}` : `stremio:///detail/movie/${id}/${encodeURIComponent(f.id)}`;
};
// "Abrir no Stremio" ou "Abrir no Nuvio", conforme a aplicação do filme.
const textoDaApp = (f, chave) => textosDe(appDe(f))[chave];

prepararRetrospetiva({ textos: () => t, esc, link: (f) => linkFilme(f), tituloAbrir: (f) => textoDaApp(f, 'abrir_stremio') });
$('#faixa-retro').addEventListener('click', () => { if (retro) abrirRetrospetiva(retro, { nome: nomeDaConta(), notaSeries: origem() !== 'nuvio' }); });

function capa(f, extra = '') {
  return `<span class="capa"><span class="sem-capa">${esc(f.nome)}</span>${
    f.poster ? `<img loading="lazy" src="${esc(f.poster)}" alt="">` : ''}${
    f.vezes > 1 ? `<span class="selo">${f.vezes}×</span>` : ''}${extra}</span>`;
}
// Capas que não existem: fica o nome do filme. Caras que não abrem: ficam as iniciais.
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG' && e.target.closest('.capa, .cara')) e.target.remove(); }, true);

const ORDENAR = {
  recentes: maisRecente,
  antigos: maisAntigo,
  nota: (a, b) => (b.nota || 0) - (a.nota || 0),
  estreia: (a, b) => (b.ano || 0) - (a.ano || 0),
  revistos: (a, b) => b.vezes - a.vezes || maisRecente(a, b),
  az: (a, b) => a.nome.localeCompare(b.nome, t.local),
};

function desenharLista() {
  const ordem = $('#ordem').value;
  const g = $('#filtro-genero').value;
  const ano = $('#filtro-ano').value;
  const doAno = (f) => !ano || (ano === 'sem' ? !f.quando : f.quando && partes(f.quando, FUSO).ano === Number(ano));
  const escolhidos = lista.vistos
    .filter((f) => (!g || f.generos.includes(g)) && doAno(f))
    .sort(ORDENAR[ordem] || ORDENAR.recentes);
  // Um ponto no ícone diz que há filtros escolhidos, mesmo com eles escondidos.
  $('#abrir-filtros').classList.toggle('com-filtros', !!g || !!ano || ordem !== 'recentes');
  const total = lista.vistos.length;
  $('#t-lista').textContent = escolhidos.length === total ? t.filmes(total) : t.n_de_total(t.filmes(escolhidos.length), t.numero(total));
  $('#lista').innerHTML = escolhidos.slice(0, lista.mostrados).map(cartaoFilme).join('')
    || `<p class="mudo">${esc(t.nenhum)}</p>`;
  $('#ver-mais').hidden = escolhidos.length <= lista.mostrados;
}

function desenharSeries() {
  const { series, mostradas } = listaSeries;
  $('#series').innerHTML = series.slice(0, mostradas).map((s) => `<a class="filme" href="${linkFilme(s)}" title="${esc(textoDaApp(s, 'abrir_stremio'))}">
      ${capa(s)}<span class="titulo">${esc(s.nome)}</span>
      <span class="det">${[t.episodios(s.episodios), s.nota && `★ ${t.decimal(s.nota)}`].filter(Boolean).map(esc).join(' · ')}</span></a>`).join('');
  $('#ver-mais-series').hidden = series.length <= mostradas;
}
$('#ver-mais-series').addEventListener('click', () => { listaSeries.mostradas += 48; desenharSeries(); });

// Capa, título, ano · nota · quando o viste (nas séries, também os episódios).
// Usado na lista e na página de uma barra.
function cartaoFilme(f) {
  const p = f.quando ? partes(f.quando, FUSO) : null;
  const quando = p ? `${p.dia} ${t.mesesCurtos[p.mes - 1]} ${p.ano}` : t.sem_data;
  return `<a class="filme" href="${linkFilme(f)}" title="${esc(textoDaApp(f, 'abrir_stremio'))}">
      ${capa(f, eSerie(f) ? `<span class="selo de-serie">${esc(t.tag_serie)}</span>` : '')}<span class="titulo">${esc(f.nome)}</span>
      <span class="det">${[eSerie(f) && t.episodios(f.episodios), f.ano, f.nota && `★ ${t.decimal(f.nota)}`, quando].filter(Boolean).map(esc).join(' · ')}</span></a>`;
}

$('#abrir-filtros').addEventListener('click', () => {
  const abrir = $('#filtros').hidden;
  $('#filtros').hidden = !abrir;
  $('#abrir-filtros').setAttribute('aria-expanded', String(abrir));
});
$('#ordem').addEventListener('change', () => { lista.mostrados = 60; desenharLista(); });
$('#filtro-genero').addEventListener('change', () => { lista.mostrados = 60; desenharLista(); });
$('#filtro-ano').addEventListener('change', () => { lista.mostrados = 60; desenharLista(); });
$('#ver-mais').addEventListener('click', () => { lista.mostrados += 120; desenharLista(); });

// ——— Instalar a extensão no Stremio ———

// O link leva a língua do painel, por isso é feito de novo de cada vez.
async function linkDaExtensao() {
  if (estado.modo === 'demo') return t.lingua === 'pt' ? 'demo' : `demo-${t.lingua}`;
  if (estado.modo === 'nuvio') throw new Error('a extensão é só para contas do Stremio');
  const pedido = leStremio() ? { authKey: contas.stremio.authKey } : { cfg: estado.cfg };
  const r = await fetch('/api/ligar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...pedido, fuso: FUSO, lingua: t.lingua }),
  });
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()).cfg;
}

$('#instalar').addEventListener('click', async () => {
  const botao = $('#instalar');
  botao.disabled = true;
  try {
    const cfg = await linkDaExtensao();
    const url = `${location.origin}/${cfg}/manifest.json`;
    $('#instalar-url').value = url;
    $('#instalar-abrir').href = url.replace(/^https?:\/\//, 'stremio://');
    // O Stremio troca stremio:// por https://, que não existe num endereço local:
    // aqui só serve copiar o link e colá-lo na pesquisa das extensões.
    const local = location.protocol === 'http:';
    $('#instalar-abrir').hidden = local;
    $('#instalar-local').hidden = !local;
    $('#instalar-cuidado').hidden = eDemo(cfg);
    $('#janela-instalar').showModal();
  } catch {
    alert(t.erro_instalar);
  } finally {
    botao.disabled = false;
  }
});
$('#instalar-fechar').addEventListener('click', () => $('#janela-instalar').close());
async function copiar(campo, botao) {
  try { await navigator.clipboard.writeText(campo.value); } catch { campo.select(); document.execCommand('copy'); }
  botao.textContent = t.copiado;
  setTimeout(() => { botao.textContent = t.copiar; }, 2000);
}
$('#instalar-copiar').addEventListener('click', () => copiar($('#instalar-url'), $('#instalar-copiar')));

// ——— Partilhar a página ———
//
// O link leva as estatísticas que estão à vista (partilhar.js); não passa nada
// pelo servidor. Refaz-se quando o nome muda.

function fazerLink() {
  const { vistos, series } = ultimoLido;
  const datas = [...vistos, ...series].flatMap((x) => [x.quando, x.adicionado]).filter(Boolean);
  const url = `${location.origin}/#${criarPartilha(ultimoLido, {
    metas: ultimasMetas, fuso: FUSO, modo: estado.modo === 'stremio' ? 'conta' : estado.modo,
    nome: $('#partilhar-nome').value, desde: datas.length ? datas.reduce((a, b) => Math.min(a, b)) : null,
  })}`;
  $('#partilhar-url').value = url;
  $('#partilhar-comprido').hidden = url.length <= LINK_COMPRIDO;
}

$('#partilhar').addEventListener('click', () => {
  $('#partilhar-nome').value = nomeDaConta();
  fazerLink();
  $('#partilhar-enviar').hidden = !navigator.share;
  $('#janela-partilhar').showModal();
});
$('#partilhar-nome').addEventListener('input', fazerLink);
$('#partilhar-fechar').addEventListener('click', () => $('#janela-partilhar').close());
$('#partilhar-copiar').addEventListener('click', () => copiar($('#partilhar-url'), $('#partilhar-copiar')));
$('#partilhar-enviar').addEventListener('click', async () => {
  try { await navigator.share({ title: t.titulo, url: $('#partilhar-url').value }); } catch { /* desistiu de enviar */ }
});

// Abrir a página que outra pessoa partilhou.
async function abrirPartilhada() {
  let lida;
  try {
    lida = lerPartilha(location.hash);
  } catch {
    history.replaceState(null, '', '/');
    mostrar('entrada');
    erroEntrada('erro_partilha');
    $('#erro-entrada').scrollIntoView({ block: 'center' }); // no telemóvel fica abaixo do ecrã
    return;
  }
  partilhada = lida;
  estado = { modo: 'partilhada', cfg: null };
  FUSO = 'UTC';
  mostrar('carregar');
  progresso(0.02, t.a_preparar);
  await construir(lida.lido);
}

// Volta ao fuso deste navegador.
function fecharPartilhada() {
  if (!partilhada) return;
  partilhada = null;
  FUSO = FUSO_DAQUI;
}

$('#partilha-entrar').addEventListener('click', () => {
  history.replaceState(null, '', '/');
  erroEntrada(null);
  estado = { modo: null, cfg: null };
  carregarContas();
});
// Um link colado numa página já aberta só muda o que está depois do "#".
addEventListener('hashchange', () => { if (ePartilha(location.hash)) location.reload(); });

// ——— Botões da entrada ———

// Sai das duas contas (a sessão do Nuvio termina também do lado dele).
function sair() {
  if (contas.nuvio?.renovar) terminarNuvio(contas.nuvio);
  contas.stremio = null;
  contas.nuvio = null;
  leituras = {};
  guardarContas();
  guardado.apagar(CHAVE_VISTA);
  estado = { modo: null, cfg: null };
  if (location.pathname !== '/' || location.search) history.replaceState(null, '', '/');
  erroEntrada(null);
  mostrar('entrada');
}

$('#entrar-link').addEventListener('click', entrarComLink);
$('#entrar-nuvio').addEventListener('click', entrarNoNuvio);
$('#cancelar-link').addEventListener('click', () => { cancelarLink?.(); mostrar('entrada'); });
$('#form-login').addEventListener('submit', entrarComPalavraPasse);
$('#trocar-perfil').addEventListener('click', () => escolherPerfil(false));
// Cancelar a escolha: volta ao perfil que estava aberto; se ainda não havia
// nenhum, desiste do Nuvio (e volta à conta do Stremio, se houver).
$('#cancelar-perfil').addEventListener('click', () => {
  if (contas.nuvio && contas.nuvio.perfil == null) {
    terminarNuvio(contas.nuvio);
    contas.nuvio = null;
    guardarContas();
  }
  carregarContas(true);
});
$('#ver-exemplo').addEventListener('click', () => {
  estado = { modo: 'demo', cfg: 'demo' };
  carregarDoServidor('demo');
});
$('#sair').addEventListener('click', sair);
// "Ver os meus filmes" no exemplo: as contas deste navegador, ou a entrada.
$('#demo-entrar').addEventListener('click', () => {
  if (location.pathname !== '/' || location.search) history.replaceState(null, '', '/');
  erroEntrada(null);
  carregarContas();
});
// Juntar a outra conta: a entrada, só com ela.
$('#juntar').addEventListener('click', () => {
  erroEntrada(null);
  mostrar('entrada');
});
$('#voltar-painel').addEventListener('click', () => {
  cancelarLink?.();
  erroEntrada(null);
  carregarContas(true);
});
for (const b of document.querySelectorAll('[data-vista]')) {
  b.addEventListener('click', () => {
    if (b.getAttribute('aria-pressed') === 'true') return;
    guardado.escrever(CHAVE_VISTA, b.dataset.vista);
    carregarContas(true);
  });
}

// ——— Arranque ———

guardado.apagar('mv-metas-v1'); // os detalhes, até à versão 1.8.0
// Até à versão 1.3.0 havia uma só sessão, a do Stremio ou a do Nuvio, na mesma chave.
const antiga = guardado.ler(CHAVE_SESSAO);
if (antiga?.conta === 'nuvio') {
  guardado.escrever(CHAVE_NUVIO, antiga);
  guardado.apagar(CHAVE_SESSAO);
}
const sessaoStremio = guardado.ler(CHAVE_SESSAO);
const sessaoNuvio = guardado.ler(CHAVE_NUVIO);
contas.stremio = sessaoStremio?.authKey ? sessaoStremio : null;
contas.nuvio = sessaoNuvio?.renovar ? sessaoNuvio : null;

aplicarTextos();
if (ePartilha(location.hash)) {
  abrirPartilhada();
} else if (pedeExemplo) {
  estado = { modo: 'demo', cfg: 'demo' };
  carregarDoServidor('demo');
} else if (cfgDoStremio) {
  estado = { modo: 'stremio', cfg: cfgDoStremio };
  carregarDoServidor(cfgDoStremio);
} else {
  carregarContas();
}
