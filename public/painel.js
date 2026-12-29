// O painel: entrar na conta do Stremio ou do Nuvio, ler a biblioteca, ir
// buscar os detalhes de cada filme e série ao Cinemeta e desenhar as estatísticas.

import { lerBiblioteca, lerSeries, lerSeriesComDatas, lerEmCurso, seriesAMeio, juntarContas, acertarVezes, acertarEpisodios, resumoCompleto, resumoSeries, resumoGeral, maisRecente, maisAntigo, resumirMeta, anoEPaises, partes, horasDe, anoDaRetrospetiva, retrospetiva } from '/estatisticas.js';
import { daWikidata } from '/wikidata.js';
import { prepararRetrospetiva, abrirRetrospetiva } from '/retrospetiva.js';
import { procurarPessoas, perfilDaPessoa, chavePessoa } from '/pessoas.js';
import { textos, textosDoNuvio, comNome, linguaDe, LINGUAS } from '/textos.js';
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
const CHAVE_CONVITE = 'mv-convite'; // já se respondeu ao convite para instalar a extensão

const guardado = {
  ler(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  escrever(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem espaço ou bloqueado */ } },
  apagar(k) { try { localStorage.removeItem(k); } catch { /* idem */ } },
};

const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const duracao = (min) => (min >= 60 ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}min` : `${min} min`);

// /<cfg>/configure é o que o Stremio e o Nuvio abrem no botão "Configurar" da extensão.
const caminho = location.pathname.split('/').filter(Boolean);
const eDemo = (x) => /^demo(-[a-z]{2})?$/.test(x || '');
const cfgDaExtensao = caminho.length === 2 && caminho[1] === 'configure' && !eDemo(caminho[0]) ? caminho[0] : null;
const parametros = new URLSearchParams(location.search);
const pedeExemplo = eDemo(caminho[0]) || parametros.has('exemplo');
// ?retrospetiva=2025 mostra a retrospetiva desse ano fora de dezembro e janeiro.
const ANO_RETRO_PEDIDO = /^\d{4}$/.test(parametros.get('retrospetiva') || '') ? Number(parametros.get('retrospetiva')) : null;

// ——— Língua ———

const linguaEscolhida = parametros.get('lang') || guardado.ler(CHAVE_LINGUA);
// base: as frases na língua escolhida; t: as frases para a conta aberta.
let base = textos(linguaDe(linguaEscolhida, navigator.languages || [], navigator.language));
let t = base;

// Na página de outra pessoa, as frases não tratam por "tu" quem a está a ver.
const deOutraPessoa = new WeakMap();
function frases() {
  if (!partilhada) return base;
  if (!deOutraPessoa.has(base)) deOutraPessoa.set(base, { ...base, ...DE_OUTRO[base.lingua] });
  return deOutraPessoa.get(base);
}
const textosDe = (conta) => (conta === 'nuvio' ? textosDoNuvio(frases()) : frases());

const seletor = $('#lingua');
seletor.innerHTML = Object.entries(LINGUAS).map(([codigo, nome]) => `<option value="${codigo}" lang="${codigo}">${nome}</option>`).join('');

let ultimoErro = null;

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
  // Com as duas contas, o convite fala das duas aplicações.
  if (origem() === 'juntos') {
    for (const el of document.querySelectorAll('#convite [data-t^="convite_"]')) el.textContent = comNome(base[el.dataset.t], 'Stremio\u00a0/\u00a0Nuvio');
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
  if (numeros) desenhar();
});

// ——— Vistas ———

// As contas deste navegador: a do Stremio ({ authKey, nome }) e a do Nuvio
// ({ conta: 'nuvio', acesso, renovar, expira, perfil, nome, perfis, extensoes },
// com o link da extensão de cada perfil). Pode haver as duas, e então o painel
// junta-as (ou mostra só uma, à escolha).
const contas = { stremio: null, nuvio: null };
function guardarContas() {
  if (contas.stremio) guardado.escrever(CHAVE_SESSAO, contas.stremio);
  else guardado.apagar(CHAVE_SESSAO);
  if (contas.nuvio) guardado.escrever(CHAVE_NUVIO, contas.nuvio);
  else guardado.apagar(CHAVE_NUVIO);
}

// modo: null (por entrar), 'conta' (Stremio), 'nuvio', 'juntos' (Stremio e
// Nuvio), 'extensao' (aberto a partir dela; conta diz se é a do 'stremio' ou a
// do 'nuvio'), 'demo' ou 'partilhada' (a página de outra pessoa, aberta com um
// link de partilhar.js).
let estado = { modo: null, cfg: null };
// { modo, nome, criado, porSeparar } da página partilhada que está aberta (ver partilhar.js).
let partilhada = null;
// De que contas vêm os números que estão à vista.
const origem = () => (estado.modo === 'partilhada' ? partilhada.modo : estado.modo !== 'extensao' ? estado.modo : estado.conta === 'nuvio' ? 'nuvio' : 'conta');
const agoraMs = () => partilhada?.criado ?? Date.now();
const contaAberta = () => (origem() === 'nuvio' ? 'nuvio' : 'stremio');
const leStremio = () => estado.modo === 'conta' || estado.modo === 'juntos';
const leNuvio = () => estado.modo === 'nuvio' || estado.modo === 'juntos';
const temConta = () => !!(contas.stremio || contas.nuvio);
const VISTA_DO_MODO = { conta: 'stremio', nuvio: 'nuvio', juntos: 'juntos' };
// Onde se pode instalar a extensão com o que está à vista.
const aplicacoes = () => ($('#vista-painel').hidden || estado.modo === 'partilhada' ? [] : estado.modo === 'juntos' ? ['stremio', 'nuvio'] : [contaAberta()]);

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
  const deOutro = estado.modo === 'partilhada';
  const apps = aplicacoes();
  for (const b of document.querySelectorAll('[data-instalar]')) b.hidden = !apps.includes(b.dataset.instalar);
  if (!apps.length) $('#convite').hidden = true;
  $('#partilhar').hidden = !noPainel || deOutro || estado.modo === 'demo';
  $('#trocar-perfil').hidden = !noPainel || !leNuvio() || !(contas.nuvio?.perfis > 1);
  $('#sair').hidden = !noPainel || deOutro || estado.modo === 'demo';
  $('#filtro-tipo').hidden = !noPainel || !temDois();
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
    numeros = null;
    semFiltros();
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
const lerStremio = async (itens) => ({ ...lerBiblioteca(itens), series: await lerSeries(itens), emCurso: await lerEmCurso(itens) });
const lerNuvio = ({ filmes, series, emCurso }) => ({ ...lerBiblioteca(filmes), series: lerSeriesComDatas(series), emCurso });

// Lê o histórico das contas deste navegador (as que a vista mostra) e desenha.
// daMemoria: usa o que já foi lido (ao trocar de vista), e mantém os filtros.
async function carregarContas(daMemoria = false) {
  fecharPartilhada();
  estado = { modo: modoDasContas(), cfg: null };
  if (!daMemoria) {
    leituras = {};
    semFiltros();
  }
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
      leituras.stremio = await lerStremio(itens);
    } catch (e) {
      falhaStremio(e);
      return;
    }
  }
  if (leNuvio() && !leituras.nuvio) {
    progresso(0.02, textosDe('nuvio').a_ler);
    try {
      leituras.nuvio = lerNuvio(nuvio.lerHistorico(await comNuvio((acesso) => nuvio.historico(acesso, contas.nuvio.perfil))));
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

// A biblioteca vem do servidor da extensão (exemplo, ou aberto a partir dela).
async function carregarDoServidor(cfg) {
  mostrar('carregar');
  progresso(0.02, eDemo(cfg) ? t.a_preparar : t.a_ler);
  try {
    const r = await fetch(`/${encodeURIComponent(cfg)}/biblioteca.json`);
    if (!r.ok) throw Object.assign(new Error(String(r.status)), { estado: r.status });
    const { itens, lingua, ...lido } = await r.json();
    // Aberto a partir da extensão, sem língua escolhida neste navegador: a dela.
    if (lingua && !linguaEscolhida && !eDemo(cfg) && lingua !== t.lingua) {
      base = textos(lingua);
      aplicarTextos();
    }
    await construir(itens ? await lerStremio(itens) : lerNuvio(lido));
  } catch (e) {
    const conta = contaAberta();
    estado = { modo: null, cfg: null };
    history.replaceState(null, '', '/');
    mostrar('entrada');
    erroEntrada(e.estado === 401 || e.estado === 404 ? 'erro_link' : 'erro_historico', conta);
  }
}

// ——— Nuvio ———
//
// A sessão fica neste navegador (contas.nuvio), e as chaves novas também, sempre
// que se renovam.

const comNuvio = (fazer) => {
  const s = contas.nuvio;
  return nuvio.comSessao(s, () => { if (contas.nuvio === s) guardarContas(); }, fazer);
};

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

// Espera que se confirme um código em nuvio.tv/link. Devolve a sessão, ou null se o código
// deixou de servir ou se entretanto se desistiu.
async function esperarConfirmacao(pedido, desistiu) {
  const limite = Date.now() + 5 * 60 * 1000;
  while (Date.now() < limite) {
    await esperar(pedido.intervalo);
    if (desistiu()) return null;
    let situacao;
    try {
      situacao = await nuvio.estadoDoCodigo(pedido);
    } catch { continue; } // tenta outra vez daqui a pouco
    if (situacao === 'pending') continue;
    return situacao === 'approved' && !desistiu() ? nuvio.sessaoDoCodigo(pedido) : null; // ou expirado, ou cancelado
  }
  return null;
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
  let erro = 'erro_codigo';
  try {
    const sessao = await esperarConfirmacao(pedido, () => cancelado);
    if (sessao) return entrouNoNuvio(sessao);
  } catch {
    erro = 'erro_ligacao';
  }
  if (!cancelado) {
    mostrar('entrada');
    erroEntrada(erro, 'nuvio');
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
    await nuvio.comSessao(s, () => {}, nuvio.terminarSessao);
  } catch { /* fica a expirar sozinha */ }
}

// ——— Cinemeta: géneros, realizadores, notas… ———

// { id: { …resumirMeta, t: o dia em que se leu, e da Wikidata w: o ano (nos filmes) e o: os países, com o peso } }.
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
          // Um título que deixou de vir não apaga o que já se sabia dele. O que a Wikidata não
          // sabia (0 e sem países) volta a perguntar-se.
          const { w, o } = metas[id] || {};
          metas[id] = { ...(nova.n ? nova : metas[id]), w: w || undefined, o: o && Object.keys(o).length ? o : undefined, t: hoje() };
          if (tipos.get(id) === 'series') metas[id].s ??= []; // já se sabe que não tem temporadas
        }
      } catch { /* fica para a próxima visita */ }
      aoLer();
    }
  };
  await Promise.all(Array.from({ length: Math.min(12, fila.length) }, trabalhador));
}

// O ano só serve nos filmes: o das séries, no Cinemeta, é o da primeira temporada.
const porConfirmar = (tipos) => [...tipos].filter(([id, tipo]) => {
  const m = asMetas()[id];
  return !m?.o || Array.isArray(m.o) || (tipo === 'movie' && m.w === undefined); // até à versão 1.12, os países não tinham peso
}).map(([id]) => id);
function guardarConfirmados(lidos, tipos) {
  for (const [id, { ano, paises }] of Object.entries(lidos)) {
    if (asMetas()[id]) Object.assign(asMetas()[id], { o: paises }, tipos.get(id) === 'movie' && { w: ano });
  }
}

async function detalhes(titulos) {
  const metas = asMetas();
  const tipos = tiposDe(titulos);
  // As séries guardadas por uma versão antiga da página não têm os episódios por temporada (s).
  const fila = [...tipos.keys()].filter((id) => !(id in metas) || (tipos.get(id) === 'series' && !metas[id].s));
  const total = fila.length;
  if (!total) return metas;
  const series = fila.filter((id) => tipos.get(id) === 'series').length;
  let feitos = 0;
  progresso(0.05, t.a_juntar(eTambem(total - series && t.filmes(total - series), series && t.series(series))), t.x_de_y(0, t.numero(total)));
  const confirmados = daWikidata(porConfirmar(tipos));
  await buscarMetas(fila, tipos, () => {
    feitos += 1;
    progresso(0.05 + 0.93 * (feitos / total), null, t.x_de_y(t.numero(feitos), t.numero(total)));
    if (feitos % 100 === 0) guardado.escrever(CHAVE_METAS, metas);
  });
  guardarConfirmados(await confirmados, tipos);
  guardado.escrever(CHAVE_METAS, metas);
  return metas;
}

async function renovarDetalhes({ vistos, porAcabar, series, emCurso = [] }) {
  const metas = asMetas();
  const tipos = tiposDe([...vistos, ...porAcabar, ...series, ...emCurso]);
  const velhos = [...tipos.keys()].filter((id) => metas[id] && !(metas[id].t > hoje() - VALIDADE)).sort((a, b) => (metas[a].t || 0) - (metas[b].t || 0));
  const faltam = porConfirmar(tipos);
  if (!velhos.length && !faltam.length) return;
  const confirmados = daWikidata(faltam).then((lidos) => {
    const oQueSeVe = () => JSON.stringify(Object.keys(lidos).map((id) => anoEPaises(metas[id])));
    const antes = oQueSeVe();
    guardarConfirmados(lidos, tipos);
    // Os que não chegaram a tempo do primeiro desenho acertam-se já.
    if (oQueSeVe() !== antes && ultimoLido?.vistos === vistos && !$('#vista-painel').hidden && !document.querySelector('dialog[open], .menu-tipo:not([hidden])')) contar();
  });
  await Promise.all([buscarMetas(velhos.slice(0, MAX_RENOVAR), tipos), confirmados]);
  guardado.escrever(CHAVE_METAS, metas);
}

// lido: { vistos, porAcabar, series, emCurso }, de lerStremio, do Nuvio ou de juntarContas.
let ultimoLido = null;
let ultimasMetas = {};
async function construir(lido) {
  const { vistos, porAcabar, series, emCurso = [] } = lido;
  const metas = await detalhes([...vistos, ...porAcabar, ...series, ...emCurso]);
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
  const { vistos, porAcabar, series, emCurso } = ultimoLido;
  // Numa página partilhada, já vêm contados.
  if (!partilhada) {
    acertarVezes(vistos, ultimasMetas);
    acertarEpisodios(series, ultimasMetas);
  }
  numeros = {
    vistos,
    porAcabar: [...porAcabar, ...seriesAMeio(emCurso, ultimasMetas, agoraMs())].sort(maisRecente),
    r: resumoCompleto(vistos, ultimasMetas, { fuso: FUSO, agora: agoraMs() }),
    rs: resumoSeries(series, ultimasMetas, agoraMs()),
    vistas: {},
  };
  desenhar();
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

// "57 filmes e 2 séries", ou só uns dos dois. Sem nada, o zero é do que se está a ver
// (tipo: 'filmes', 'series' ou 'ambos').
function contagem(titulos, tipo = 'filmes') {
  const series = titulos.filter(eSerie).length;
  const filmes = titulos.length - series;
  if (!titulos.length) return eTambem(tipo !== 'series' && t.filmes(0), tipo !== 'filmes' && t.series(0));
  return eTambem(filmes && t.filmes(filmes), series && t.series(series));
}

// As partes de uma barra: os filmes e, a seguir, as séries, cada uma com a sua cor.
function partesDaBarra(titulos) {
  const series = titulos.filter(eSerie).length;
  return [['de-filmes', titulos.length - series], ['de-series', series]].filter(([, n]) => n)
    .map(([classe, n]) => `<span class="${classe}" style="flex-grow:${n}"></span>`).join('');
}

// Nomes de alguns títulos para a dica, e o convite a clicar.
function detalheDica(titulos, tipo, max = 5) {
  const nomes = titulos.map((f) => f.nome);
  return `${esc(contagem(titulos, tipo))}${nomes.length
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

// dados: [{ x, titulo, titulos }]; a altura é o número de títulos. tipo: o que se está a ver.
function colunas(alvo, dados, contexto, tipo) {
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
        aria-label="${esc(`${d.titulo}: ${contagem(d.titulos, tipo)}`)}"><i style="height:${pct(d.valor)}">${partesDaBarra(d.titulos)}</i>${
        i === iMax && max > 0 ? `<b style="bottom:${pct(max)}">${t.numero(max)}</b>` : ''}</div>`).join('')}</div>
    </div>
    <div class="eixo-x" aria-hidden="true">${dados.map((d) => `<span>${esc(d.x)}</span>`).join('')}</div>
  </div>`;
  ligarDicas(alvo, '.barra', (i) => ({ titulo: dados[i].titulo, detalhe: detalheDica(dados[i].titulos, tipo) }));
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
      <span class="pista"><i style="width:calc(${d.valor / max} * (100% - 3em))">${partesDaBarra(d.titulos)}</i><b>${t.numero(d.valor)}</b></span>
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
  if (!pessoas.length) return;
  try { await procurarPessoas(pessoas, t.lingua, pessoasGuardadas); } catch { /* fica o que já se sabe */ }
  guardado.escrever(CHAVE_PESSOAS, pessoasGuardadas);
  const procuradas = new Set(pessoas.map((p) => chavePessoa(p.nome, p.papel)));
  for (const el of document.querySelectorAll('.linha .cara, .retro .cara')) {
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

// ——— Filmes, séries ou os dois ———
//
// O filtro do cabeçalho vale para a página toda. Em cada elemento, as bolinhas (a roxa são os
// filmes, a laranja as séries) deixam escolher só para ele. Começa sempre tudo junto, e mexer
// no filtro do cabeçalho desfaz as escolhas de cada elemento.

let geral = 'ambos'; // 'filmes', 'series' ou 'ambos'
let escolhas = {}; // { elemento: tipo }, os que têm uma escolha própria
function semFiltros() {
  geral = 'ambos';
  escolhas = {};
}
let numeros = null; // o que contar() deixou para desenhar: { r, rs, vistos, porAcabar, vistas }

const temDois = () => !!numeros?.vistos.length && numeros.rs.total > 0;
// De que tipos há títulos que contam para um elemento. (ambos: há dos dois, sem se saber quais
// são de cada um.)
const haEm = (titulos, conta = () => true) => ({
  filmes: titulos.some((x) => !eSerie(x) && conta(x)),
  series: titulos.some((x) => eSerie(x) && conta(x)),
});

// O que mostrar num elemento, conforme os tipos que há nele ('ambos' também sem nenhum, para
// dizer que não há dados). null: não tem nada do que se pediu no cabeçalho.
function tipoDe(id, ha) {
  if (ha.filmes && ha.series) return escolhas[id] || geral;
  const unico = ha.filmes ? 'filmes' : ha.series ? 'series' : 'ambos';
  return geral === 'ambos' || geral === unico ? unico : null;
}
const semNada = (ha) => !ha.filmes && !ha.series && !ha.ambos;

// Os títulos de um tipo (ou dos dois), com o resumo deles e agrupados por tudo o que a
// página mostra. Faz-se quando é precisa, e serve até haver números novos.
function vista(tipo) {
  const { r, rs, vistas } = numeros;
  if (vistas[tipo]) return vistas[tipo];
  const filmes = tipo === 'series' ? [] : numeros.vistos;
  const series = tipo === 'filmes' ? [] : rs.lista;
  const rg = resumoGeral(filmes, series, { fuso: FUSO, agora: agoraMs() });
  const por = Object.fromEntries(['ano', 'mes', 'semana', 'hora', 'decada', 'generos', 'realizadores', 'elenco', 'paises'].map((c) => [c, new Map()]));
  const juntar = (campo, chave, f) => {
    if (!por[campo].has(chave)) por[campo].set(chave, []);
    por[campo].get(chave).push(f);
  };
  for (const f of rg.titulos) {
    for (const campo of ['generos', 'realizadores', 'elenco', 'paises']) for (const x of f[campo]) juntar(campo, x, f);
    if (f.ano) juntar('decada', Math.floor(f.ano / 10) * 10, f);
    if (!f.quando) continue;
    const p = partes(f.quando, FUSO);
    juntar('ano', p.ano, f);
    juntar('mes', `${p.ano}-${String(p.mes).padStart(2, '0')}`, f);
    juntar('semana', p.semana, f);
    juntar('hora', p.hora, f);
  }
  const emHoras = (minutos) => Math.round(minutos / 60);
  // As horas das duas são a soma das de cada uma, já arredondadas: é o que se vê ao trocar.
  return (vistas[tipo] = {
    tipo, rg, por, titulos: rg.titulos,
    horasFilmes: filmes.length ? emHoras(r.minutosVistos) : 0,
    horasSeries: series.length ? emHoras(rs.minutos) : 0,
    horasADar: (filmes.length ? horasDe(r.tempoReal) : 0) + (series.length ? horasDe(rs.tempoReal) : 0),
    desde: partilhada?.porSeparar && tipo !== 'ambos' ? null : Math.min((filmes.length && r.desde) || Infinity, (series.length && rs.desde) || Infinity),
  });
}

// As bolinhas de um elemento, juntas como no logótipo: só as dos tipos que há nele.
const bolinhas = (ha, tipo) => `<span class="bolinhas">${['filmes', 'series'].filter((x) => ha[x] || ha.ambos)
  .map((x) => `<i class="ponto de-${x}${tipo === 'ambos' || tipo === x ? '' : ' fora'}"></i>`).join('')}</span>`;

// O menu que abre no filtro do cabeçalho (o elemento "tudo") ou nas bolinhas de um elemento.
const menuTipo = $('#menu-tipo');
let menuDe = null; // as bolinhas que o abriram

function abrirMenu(botao) {
  fecharMenu();
  menuDe = botao;
  const id = botao.dataset.elemento;
  const tipo = id === 'tudo' ? geral : tipoDe(id, (CARTOES[id] || QUADRADOS[id]).ha());
  for (const o of menuTipo.children) o.setAttribute('aria-checked', String(o.dataset.tipo === tipo));
  menuTipo.hidden = false;
  botao.setAttribute('aria-expanded', 'true');
  // Por baixo das bolinhas (ou por cima, se não couber), sem sair do ecrã.
  const b = botao.getBoundingClientRect();
  const { width, height } = menuTipo.getBoundingClientRect();
  const x = Math.max(8, Math.min(b.left, document.documentElement.clientWidth - width - 8));
  const y = b.bottom + 6 + height > innerHeight && b.top > height + 14 ? b.top - height - 6 : b.bottom + 6;
  menuTipo.style.left = `${x + scrollX}px`;
  menuTipo.style.top = `${y + scrollY}px`;
  menuTipo.querySelector('[aria-checked="true"]').focus({ preventScroll: true });
}

function fecharMenu() {
  if (!menuDe) return;
  menuTipo.hidden = true;
  menuDe.setAttribute('aria-expanded', 'false');
  menuDe = null;
}

// No cabeçalho, desenha tudo outra vez; num elemento, só esse.
function escolherTipo(id, tipo) {
  if (id === 'tudo') {
    geral = tipo;
    escolhas = {};
    desenhar();
  } else {
    if (tipo === geral) delete escolhas[id];
    else escolhas[id] = tipo;
    if (CARTOES[id]) desenharCartao(id);
    else document.getElementById(id).outerHTML = quadrado(id);
    procurarCaras(porProcurar.splice(0));
  }
  document.querySelector(`[data-elemento="${id}"]`)?.focus({ preventScroll: true });
}

document.addEventListener('click', (e) => {
  const botao = e.target.closest('button[data-elemento]');
  if (!botao) return;
  if (menuDe === botao) fecharMenu();
  else abrirMenu(botao);
});
document.addEventListener('pointerdown', (e) => { if (menuDe && !menuTipo.contains(e.target) && !menuDe.contains(e.target)) fecharMenu(); });
addEventListener('resize', fecharMenu);
menuTipo.addEventListener('click', (e) => {
  const opcao = e.target.closest('[data-tipo]');
  if (!opcao) return;
  const id = menuDe.dataset.elemento;
  fecharMenu();
  escolherTipo(id, opcao.dataset.tipo);
});
menuTipo.addEventListener('keydown', (e) => {
  const opcoes = [...menuTipo.children];
  const passo = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (passo) {
    e.preventDefault();
    opcoes[(opcoes.indexOf(document.activeElement) + passo + opcoes.length) % opcoes.length].focus();
  } else if (e.key === 'Escape' || e.key === 'Tab') {
    e.preventDefault();
    const botao = menuDe;
    fecharMenu();
    botao.focus({ preventScroll: true });
  }
});

// ——— Desenhar o painel ———

let retro = null; // a retrospetiva do ano, quando há
const nomeDaConta = () => partilhada?.nome || (leStremio() && contas.stremio?.nome) || (leNuvio() && contas.nuvio?.nome) || '';

function desenhar() {
  const { vistos, rs } = numeros;
  dica.hidden = true;
  fecharMenu();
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

  // Sem filmes e séries, não há o que filtrar.
  if (!temDois()) geral = 'ambos';
  const filtro = $('#filtro-tipo');
  filtro.hidden = !temDois();
  filtro.innerHTML = bolinhas({ filmes: true, series: true }, geral) + esc(t[`tag_${geral}`]);
  filtro.title = t.escolher_tipo;
  filtro.setAttribute('aria-label', `${t.mostrar_rotulo}: ${t[`tag_${geral}`]}`);

  desenharTopo(vista(geral));
  $('#mosaico').innerHTML = Object.keys(QUADRADOS).map(quadrado).join('');
  Object.keys(CARTOES).forEach(desenharCartao);
  // Realizadores, atores e países, lado a lado: se um não tiver nada, os outros dividem a linha.
  const trio = [...document.querySelectorAll('.trio')];
  const quantos = trio.filter((c) => !c.hidden).length;
  for (const c of trio) {
    c.classList.toggle('terco', quantos === 3);
    c.classList.toggle('metade', quantos === 2);
  }
  procurarCaras(porProcurar.splice(0));
}

// Os números grandes: os filmes e, ao lado, os episódios de séries.
function desenharTopo(v) {
  const { r, rs } = numeros;
  const nome = nomeDaConta();
  $('#ola').textContent = partilhada ? t.part_ola(nome) : nome ? t.ola(nome) : t.ja_viste;
  $('#total').innerHTML = [
    v.tipo !== 'series' && [r.total, t.filme_palavra(r.total)],
    v.tipo !== 'filmes' && rs.episodios && [rs.episodios, t.episodio_palavra(rs.episodios)],
  ].filter(Boolean).map(([n, palavra]) => `<span>${t.numero(n)}<small>${esc(palavra)}</small></span>`).join(' ');
  const inicio = Number.isFinite(v.desde) ? partes(v.desde, FUSO) : null;
  $('#frase').textContent = v.titulos.length
    ? [inicio && t.desde(t.meses[inicio.mes - 1], inicio.ano),
      eTambem(v.horasFilmes && t.horas_cinema(t.numero(v.horasFilmes)), v.horasSeries && t.horas_series(t.numero(v.horasSeries))),
      v.rg.notaMedia && t.nota_media_frase(t.decimal(v.rg.notaMedia))].filter(Boolean).join(' · ')
    : t.sem_filmes;
}

// Os quadradinhos: os tipos que há em cada um e, com a vista escolhida, [rótulo, valor, nota,
// se o valor é um texto]. Sem dados, só ficam os que têm `sempre`. O Nuvio não guarda o tempo
// a dar nem quantas vezes se viu cada título: só com ele, esses dois ficam de fora (juntos,
// são os do Stremio). Juntos, o da nota (que já está na frase) dá lugar a quantos títulos
// estão nas duas contas.
const todos = () => vista('ambos').titulos;
const comReproducao = () => origem() !== 'nuvio';
const nasDuas = () => origem() === 'juntos';
const QUADRADOS = {
  'q-horas': {
    sempre: true,
    ha: () => haEm(todos(), (f) => f.minutos),
    ver(v) {
      const horas = v.horasFilmes + v.horasSeries;
      return [t.t_horas, t.numero(horas), horas >= 36 ? t.t_dias_seguidos(t.numero(horas / 24)) : t.t_duracao];
    },
  },
  'q-tempo': {
    se: comReproducao,
    // Um link antigo só tem o total dos dois.
    ha: () => (partilhada?.porSeparar ? { ambos: todos().some((f) => f.tempoReal) } : haEm(todos(), (f) => f.tempoReal)),
    ver: (v) => [t.t_tempo, `${t.numero(v.horasADar)} h`, t.t_tempo_nota],
  },
  'q-series': {
    ha: () => haEm(numeros.rs.lista),
    ver: () => [t.t_series, t.numero(numeros.rs.total), t.episodios(numeros.rs.episodios)],
  },
  'q-ano': {
    sempre: true,
    ha: () => haEm(todos()),
    ver({ rg: { anoAtual }, por, tipo }) {
      const noAno = (ano) => contagem(por.ano.get(ano) || [], tipo);
      return [t.t_ano(anoAtual), noAno(anoAtual), t.t_ano_nota(noAno(anoAtual - 1), anoAtual - 1), true];
    },
  },
  'q-revistos': {
    sempre: true,
    se: comReproducao,
    ha: () => haEm(todos(), (f) => f.vezes), // 0 nas séries de um link antigo: não se sabe
    ver: (v) => [t.t_revistos, contagem(v.titulos.filter((f) => f.vezes > 1), v.tipo), t.t_revistos_nota, true],
  },
  'q-dois': {
    sempre: true,
    se: nasDuas,
    ha: () => haEm(todos()),
    ver(v) {
      const so = (conta) => t.numero(v.titulos.filter((f) => f.em?.length === 1 && f.em[0] === conta).length);
      return [t.t_nos_dois, contagem(v.titulos.filter((f) => f.em?.length > 1), v.tipo), t.t_nos_dois_nota(so('stremio'), so('nuvio')), true];
    },
  },
  'q-nota': {
    se: () => !nasDuas(),
    ha: () => haEm(todos(), (f) => f.nota),
    ver: (v) => [t.t_nota, t.decimal(v.rg.notaMedia), t[`tag_${v.tipo}`]],
  },
  'q-genero': {
    ha: () => haEm(todos(), (f) => f.generos.length),
    ver({ rg: { generos: [[g]] }, por }) { return [t.t_genero, t.genero(g), contagem(por.generos.get(g)), true]; },
  },
  'q-decada': {
    ha: () => haEm(todos(), (f) => f.ano),
    ver({ rg, por }) {
      const [[d]] = [...rg.decadas].sort((a, b) => b[1] - a[1]);
      return [t.t_decada, t.decada(d), contagem(por.decada.get(d)), true];
    },
  },
  'q-realizador': {
    ha: () => haEm(todos(), (f) => f.realizadores.length),
    ver({ rg: { realizadores: [[nome]] }, por }) { return [t.t_realizador, nome, contagem(por.realizadores.get(nome)), true]; },
  },
};

function quadrado(id) {
  const { ha: tipos, ver, sempre, se } = QUADRADOS[id];
  if (se && !se()) return '';
  const ha = tipos();
  const tipo = tipoDe(id, ha);
  if (!tipo || (!sempre && semNada(ha))) return '';
  const [rotulo, valor, nota, texto] = ver(vista(tipo));
  const nome = esc(t[`tag_${tipo}`]);
  const pontos = !temDois() ? '' : ha.filmes && ha.series
    ? `<button type="button" class="tag" data-elemento="${id}" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(rotulo)}: ${nome}" title="${esc(t.escolher_tipo)}">${bolinhas(ha, tipo)}</button>`
    : `<span class="tag" role="img" aria-label="${nome}" title="${nome}">${bolinhas(ha, tipo)}</span>`;
  return `<div class="tile" id="${id}">
    <div class="rotulo">${pontos}${esc(rotulo)}</div><div class="valor${texto ? ' texto' : ''}">${esc(valor)}</div>
    <div class="nota">${esc(nota)}</div></div>`;
}

// Os cartões: os tipos que há em cada um, e como se desenha com a vista escolhida. Sem dados,
// dizem-no; os que têm `esconder` não aparecem.
const comData = (f) => f.quando;
const CARTOES = {
  destaques: { esconder: true, ha: () => haEm(todos()), desenhar: desenharDestaques },
  series: { esconder: true, ha: () => haEm(numeros.rs.lista), desenhar: desenharSeries },
  tempo: { ha: () => haEm(todos(), comData), desenhar: desenharTempo },
  generos: { ha: () => haEm(todos(), (f) => f.generos.length), desenhar: (v) => desenharGeneros(v) },
  decadas: { ha: () => haEm(todos(), (f) => f.ano), desenhar: desenharDecadas },
  dias: { ha: () => haEm(todos(), comData), desenhar: desenharDias },
  horas: { ha: () => haEm(todos(), comData), desenhar: desenharHoras },
  realizadores: { ha: () => haEm(todos(), (f) => f.realizadores.length), desenhar: (v) => desenharPessoas(v, $('#g-realizadores'), 'realizadores', 'realizador', t.g_realizadores) },
  atores: { ha: () => haEm(todos(), (f) => f.elenco.length), desenhar: (v) => desenharPessoas(v, $('#g-atores'), 'elenco', 'ator', t.g_atores) },
  paises: { ha: () => haEm(todos(), (f) => f.paises.length), desenhar: (v) => desenharPaises(v) },
  meio: { esconder: true, ha: () => haEm(numeros.porAcabar), desenhar: desenharMeio },
  lista: { ha: () => haEm(todos()), desenhar: desenharHistorico },
};

function desenharCartao(id) {
  const { ha: tipos, desenhar: desenharCom, esconder } = CARTOES[id];
  const ha = tipos();
  const tipo = tipoDe(id, ha);
  const vazio = semNada(ha);
  const tag = $(`#tag-${id}`);
  tag.closest('.cartao').hidden = !tipo || (esconder && vazio);
  if (!tipo) return;
  tag.hidden = vazio;
  // Só as bolinhas: o nome fica para quem ouve a página e para quem passa por cima com o rato.
  const nome = t[`tag_${tipo}`];
  tag.innerHTML = bolinhas(ha, tipo);
  tag.setAttribute('aria-label', nome);
  tag.title = nome;
  if (tag.dataset.elemento) {
    tag.disabled = !(ha.filmes && ha.series); // com um só tipo, não há o que escolher
    if (!tag.disabled) tag.title = t.escolher_tipo;
  }
  desenharCom(vista(tipo));
}

// "Ficam de fora 2 filmes e 1 série, sem data certa…", se os houver.
function avisoSemData({ titulos }) {
  const sem = titulos.filter((f) => !f.quando);
  return sem.length ? t.sem_data_aviso(contagem(sem), sem.length) : '';
}

function desenharTempo(v) {
  const agora = partes(agoraMs(), FUSO);
  const dados = [];
  if ($('[data-tempo="ano"]').getAttribute('aria-pressed') === 'true') {
    const [primeiro] = v.rg.porAno.keys();
    if (primeiro) for (let a = primeiro; a <= agora.ano; a++) dados.push({ x: String(a), titulo: String(a), titulos: v.por.ano.get(a) || [] });
  } else {
    for (let i = 23; i >= 0; i--) {
      const total = agora.ano * 12 + (agora.mes - 1) - i;
      const ano = Math.floor(total / 12);
      const mes = (total % 12) + 1;
      const k = `${ano}-${String(mes).padStart(2, '0')}`;
      dados.push({
        x: mes === 1 ? String(ano) : mes % 3 === 1 ? t.mesesCurtos[mes - 1] : '',
        titulo: t.mesAno(k), titulos: v.por.mes.get(k) || [],
      });
    }
  }
  colunas($('#g-tempo'), dados, t.g_tempo, v.tipo);
  $('#t-tempo').textContent = t.sub_tempo + avisoSemData(v);
}
for (const b of document.querySelectorAll('[data-tempo]')) {
  b.addEventListener('click', () => {
    for (const o of document.querySelectorAll('[data-tempo]')) o.setAttribute('aria-pressed', String(o === b));
    desenharCartao('tempo');
  });
}

// Os géneros e os países: todos os títulos estão em alguma linha. Os que não têm nenhum vão na
// última. Começam por se ver só as primeiras; o botão mostra as outras.
const inteiros = new Set();
function linhasComTodos(id, nomeDe, semNenhum, quantas, { rg, por, titulos }) {
  const sem = titulos.filter((f) => !f[id].length);
  const dados = rg[id].map(([x]) => ({ nome: nomeDe(x), titulos: por[id].get(x) }));
  if (dados.length && sem.length) dados.push({ nome: semNenhum, titulos: sem });
  const cortar = !inteiros.has(id) && dados.length > quantas;
  linhas($(`#g-${id}`), cortar ? dados.slice(0, quantas) : dados, t[`g_${id}`]);
  $(`#ver-mais-${id}`).hidden = !cortar;
}
for (const id of ['generos', 'paises']) $(`#ver-mais-${id}`).addEventListener('click', () => { inteiros.add(id); desenharCartao(id); });

const desenharGeneros = (v) => linhasComTodos('generos', t.genero, t.sem_genero, 10, v);

function desenharDecadas({ rg, por, tipo }) {
  if (!rg.decadas.length) {
    $('#g-decadas').innerHTML = semDados();
    return;
  }
  const dados = [];
  for (let d = rg.decadas[0][0]; d <= rg.decadas[rg.decadas.length - 1][0]; d += 10) {
    dados.push({ x: String(d), titulo: t.decada(d), titulos: por.decada.get(d) || [] });
  }
  colunas($('#g-decadas'), dados, t.g_decadas, tipo);
}

function desenharDias(v) {
  colunas($('#g-dias'), t.diasCurtos.map((d, i) => ({ x: d, titulo: t.dias[i], titulos: v.por.semana.get(i) || [] })), t.g_dias, v.tipo);
  $('#t-dias').textContent = (v.titulos.some(comData) ? t.ves_mais(t.noDia(v.rg.diaFavorito)) : '') + avisoSemData(v);
}

function desenharHoras(v) {
  const dados = v.rg.porHora.map((_, h) => ({ x: h % 3 === 0 ? t.hora(h) : '', titulo: t.das_as(h, (h + 1) % 24), titulos: v.por.hora.get(h) || [] }));
  colunas($('#g-horas'), dados, t.g_horas, v.tipo);
  $('#t-horas').textContent = (v.titulos.some(comData) ? t.sub_horas(t.periodo(v.rg.horaFavorita)) : '') + avisoSemData(v);
}

// Realizadores e atores: as caras procuram-se todas de uma vez, no fim do desenho.
const porProcurar = [];
function desenharPessoas({ rg, por }, alvo, campo, papel, titulo) {
  const pessoas = rg[campo === 'elenco' ? 'atores' : campo].slice(0, 8).map(([nome]) => ({ nome, papel, titulos: por[campo].get(nome) }));
  linhas(alvo, pessoas, titulo);
  porProcurar.push(...pessoas);
}

const desenharPaises = (v) => linhasComTodos('paises', t.pais, t.sem_pais, 12, v);

// As principais estatísticas: uma linha de filmes e, por baixo, as mesmas categorias das séries.
// O filme mais visto só existe se algum foi visto mais do que uma vez; nas séries, contam os
// episódios vistos e, na mais longa e na mais curta, todos os que já estrearam.
const DESTAQUES = {
  filmes: () => ({
    ...numeros.r, maisVisto: numeros.r.maisRevistos[0], nomes: [t.d_revisto, t.d_longo, t.d_curto, t.d_antigo],
    visto: (f) => t.visto_vezes(t.vezes(f.vezes)), tamanho: (f) => duracao(f.minutos), estreou: (f) => t.estreou(f.ano),
  }),
  series: () => ({
    ...numeros.rs, maisVisto: numeros.rs.lista[0], nomes: [t.ds_revisto, t.ds_longo, t.ds_curto, t.ds_antigo],
    visto: (s) => t.episodios(s.episodios), tamanho: (s) => t.episodios(s.aoTodo), estreou: (s) => t.ds_estreou(s.ano),
  }),
};
function linhaDeDestaques(tipo) {
  const { maisVisto, melhor, pior, maisLongo, maisCurto, maisAntigo, nomes: [mais, longo, curto, antigo], visto, tamanho, estreou } = DESTAQUES[tipo]();
  const noImdb = (f) => t.no_imdb(t.decimal(f.nota));
  const linha = [
    [mais, maisVisto, visto],
    [t.d_melhor, melhor, noImdb],
    [t.d_pior, pior !== melhor && pior, noImdb],
    [longo, maisLongo, tamanho],
    [curto, maisCurto !== maisLongo && maisCurto, tamanho],
    [antigo, maisAntigo, estreou],
  ].filter(([, f]) => f);
  return linha.length ? `<div class="destaques de-${tipo}">${linha.map(([etiqueta, f, detalhe]) => `<a class="destaque" href="${linkFilme(f)}" title="${esc(textoDaApp(f, 'abrir_stremio'))}">
      <span class="etiqueta">${esc(etiqueta)}</span><span class="resto">${capa(f)}
      <span class="titulo">${esc(f.nome)}</span><span class="det">${esc(detalhe(f))}</span></span></a>`).join('')}</div>` : '';
}
function desenharDestaques({ tipo }) {
  $('#destaques').innerHTML = Object.keys(DESTAQUES).filter((x) => tipo === 'ambos' || tipo === x).map(linhaDeDestaques).join('') || semDados();
}

// As séries, da que tem mais episódios vistos para a que tem menos.
let seriesMostradas = 12;
function desenharSeries() {
  const { rs } = numeros;
  $('#t-series').textContent = `${t.episodios(rs.episodios)} · ${t.series(rs.total)}`;
  $('#series').innerHTML = rs.lista.slice(0, seriesMostradas).map((s) => `<a class="filme" href="${linkFilme(s)}" title="${esc(textoDaApp(s, 'abrir_stremio'))}">
      ${capa(s)}<span class="titulo">${esc(s.nome)}</span>
      <span class="det">${emLinha([t.episodios(s.episodios), s.nota && `★ ${t.decimal(s.nota)}`])}</span></a>`).join('');
  $('#ver-mais-series').hidden = rs.lista.length <= seriesMostradas;
}
$('#ver-mais-series').addEventListener('click', () => { seriesMostradas += 48; desenharSeries(); });

// O que ficou a meio: dos filmes, quanto se viu; das séries, o episódio onde se vai e quantos
// faltam (ou, se o Cinemeta não os souber, quanto se viu desse episódio).
let meioMostrados = 12;
function ondeVai(f) {
  const visto = t.pct_visto(Math.round(f.progresso * 100));
  if (!eSerie(f)) return [visto];
  const [T, E] = t.letras_episodio;
  return [
    f.episodio && `${f.temporada == null ? '' : `${T}${f.temporada} `}${E}${f.episodio}`,
    f.faltam ? t.faltam(f.faltam, t.episodios(f.faltam)) : f.progresso > 0 && visto,
  ].filter(Boolean);
}
function desenharMeio({ tipo }) {
  const titulos = numeros.porAcabar.filter((f) => tipo === 'ambos' || eSerie(f) === (tipo === 'series'));
  $('#meio').innerHTML = titulos.slice(0, meioMostrados).map((f) => {
    const barra = f.progresso > 0
      ? `<span class="meio ${eSerie(f) ? 'de-series' : 'de-filmes'}" aria-hidden="true"><i style="width:${f.progresso * 100}%"></i></span>` : '';
    return `<a class="filme" href="${linkFilme(f)}" title="${esc(textoDaApp(f, 'continuar_stremio'))}">
      ${capa(f, barra)}
      <span class="titulo">${esc(f.nome)}</span><span class="det">${ondeVai(f).map(esc).join('<br>')}</span></a>`;
  }).join('');
  $('#ver-mais-meio').hidden = titulos.length <= meioMostrados;
}
$('#ver-mais-meio').addEventListener('click', () => { meioMostrados += 48; desenharCartao('meio'); });

// O histórico: os filtros têm o que há nos títulos que se estão a ver. Os escolhidos mantêm-se
// ao mudar de língua, ou de tipo se ainda lá estiverem; com outro histórico, começam de novo.
let lista = { de: null, tipo: 'ambos', titulos: [], mostrados: 60 };
function desenharHistorico({ tipo, rg, titulos }) {
  const mesmo = lista.de === numeros.vistos;
  const opcoes = (el, primeira, outras) => {
    const antes = mesmo ? el.value : '';
    el.innerHTML = [['', primeira], ...outras].map(([valor, texto]) => `<option value="${esc(valor)}">${esc(texto)}</option>`).join('');
    el.value = antes;
    if (el.selectedIndex < 0) el.value = '';
  };
  opcoes($('#filtro-genero'), t.todos_generos, rg.generos.map(([g, n]) => [g, `${t.genero(g)} (${n})`]));
  opcoes($('#filtro-ano'), t.qualquer_ano, [
    ...[...rg.porAno].sort((a, b) => b[0] - a[0]).map(([a, n]) => [a, t.vistos_em(a, n)]),
    ...(rg.semData ? [['sem', t.sem_data_certa(rg.semData)]] : []),
  ]);
  lista = { de: numeros.vistos, tipo, titulos, mostrados: mesmo && lista.tipo === tipo ? lista.mostrados : 60 };
  desenharLista();
}

// Cada filme abre na aplicação onde foi visto: com as duas contas, a da vez mais
// recente (f.app, de juntarContas); com uma, a dessa conta.
// O id é o do catálogo de onde foi visto (f.idApp), quando não é o do IMDb.
const appDe = (f) => f.app || contaAberta();
const linkFilme = (f) => {
  const id = encodeURIComponent(f.idApp || f.id);
  if (appDe(f) === 'nuvio') return `nuvio://meta?type=${f.tipo || 'movie'}&id=${id}`;
  if (f.tipo !== 'series') return `stremio:///detail/movie/${id}/${encodeURIComponent(f.id)}`;
  // Uma série por acabar abre no episódio onde se vai.
  const episodio = f.episodio && f.temporada != null && /^tt\d+$/.test(f.id) ? `/${encodeURIComponent(`${f.id}:${f.temporada}:${f.episodio}`)}` : '';
  return `stremio:///detail/series/${id}${episodio}`;
};
// "Abrir no Stremio" ou "Abrir no Nuvio", conforme a aplicação do filme.
const textoDaApp = (f, chave) => textosDe(appDe(f))[chave];

prepararRetrospetiva({ textos: () => t, esc, link: (f) => linkFilme(f), tituloAbrir: (f) => textoDaApp(f, 'abrir_stremio'), bolinha: (f) => bolinhaDe(f), cara, procurarCaras });
$('#faixa-retro').addEventListener('click', () => { if (retro) abrirRetrospetiva(retro, { nome: nomeDaConta(), notaSeries: origem() !== 'nuvio', fuso: FUSO }); });

// Em cada cartaz, a bolinha do que ele é: roxa num filme, laranja numa série.
function bolinhaDe(f) {
  const nome = esc(eSerie(f) ? t.tag_serie : t.tag_filme);
  return `<i class="ponto no-cartaz ${eSerie(f) ? 'de-series' : 'de-filmes'}" role="img" aria-label="${nome}" title="${nome}"></i>`;
}
function capa(f, extra = '') {
  return `<span class="capa"><span class="sem-capa">${esc(f.nome)}</span>${
    f.poster ? `<img loading="lazy" src="${esc(f.poster)}" alt="">` : ''}${
    f.vezes > 1 ? `<span class="selo">${f.vezes}×</span>` : ''}${bolinhaDe(f)}${extra}</span>`;
}
// "2013 · ★ 9,0 · 13 set 2026": se não couber numa linha, só muda de linha depois de um ponto.
const emLinha = (dados) => dados.filter(Boolean).map((x) => esc(x).replace(/ /g, '\u00a0')).join('\u00a0· ');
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
  const escolhidos = lista.titulos
    .filter((f) => (!g || f.generos.includes(g)) && doAno(f))
    .sort(ORDENAR[ordem] || ORDENAR.recentes);
  // Um ponto no ícone diz que há filtros escolhidos, mesmo com eles escondidos.
  $('#abrir-filtros').classList.toggle('com-filtros', !!g || !!ano || ordem !== 'recentes');
  const total = lista.titulos.length;
  $('#t-lista').textContent = escolhidos.length === total
    ? contagem(escolhidos, lista.tipo)
    : t.n_de_total(escolhidos.length ? contagem(escolhidos) : t.numero(0), t.numero(total));
  $('#lista').innerHTML = escolhidos.slice(0, lista.mostrados).map(cartaoFilme).join('')
    || `<p class="mudo">${esc(t.nenhum)}</p>`;
  $('#ver-mais').hidden = escolhidos.length <= lista.mostrados;
}

// Capa, título, ano · nota · quando o viste (nas séries, também os episódios).
// Usado na lista e na página de uma barra.
function cartaoFilme(f) {
  const p = f.quando ? partes(f.quando, FUSO) : null;
  const quando = p ? `${p.dia} ${t.mesesCurtos[p.mes - 1]} ${p.ano}` : t.sem_data;
  return `<a class="filme" href="${linkFilme(f)}" title="${esc(textoDaApp(f, 'abrir_stremio'))}">
      ${capa(f)}<span class="titulo">${esc(f.nome)}</span>
      <span class="det">${emLinha([eSerie(f) && t.episodios(f.episodios), f.ano, f.nota && `★ ${t.decimal(f.nota)}`, quando])}</span></a>`;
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

// ——— Instalar a extensão ———

async function aoServidor(rota, dados) {
  const r = await fetch(`/api/${rota}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dados),
  });
  if (!r.ok) throw Object.assign(new Error(String(r.status)), { estado: r.status });
  return r.json();
}
const pedirLink = async (dados) => (await aoServidor('ligar', { ...dados, fuso: FUSO, lingua: t.lingua })).cfg;

function lembrarLink(cfg, perfil = contas.nuvio.perfil) {
  contas.nuvio.extensoes = { ...contas.nuvio.extensoes, [perfil]: cfg };
  guardarContas();
}

// O link da extensão para a conta aberta. O do Stremio leva a língua do painel, por isso
// faz-se de novo de cada vez. No Nuvio há um por perfil, que fica guardado com a conta (a
// língua muda-se no servidor); se ainda não houver, ou já não servir, devolve null.
async function linkDaExtensao(app) {
  if (estado.modo === 'demo') return t.lingua === 'pt' ? 'demo' : `demo-${t.lingua}`;
  if (estado.modo === 'extensao') return pedirLink({ cfg: estado.cfg });
  if (app === 'stremio') return pedirLink({ authKey: contas.stremio.authKey });
  const cfg = contas.nuvio.extensoes?.[contas.nuvio.perfil];
  if (!cfg) return null;
  try {
    return await pedirLink({ cfg });
  } catch (e) {
    if (e.estado !== 401 && e.estado !== 404) throw e;
    lembrarLink(null);
    return null;
  }
}

const janelaInstalar = $('#janela-instalar');
const codigoDaExtensao = () => nuvio.pedirCodigo('Pirate Stats (add-on)');

async function instalar(app, botao) {
  botao.disabled = true;
  let cfg;
  let codigo;
  try {
    cfg = await linkDaExtensao(app);
    if (!cfg) codigo = await codigoDaExtensao();
  } catch {
    alert(t.erro_instalar);
    return;
  } finally {
    botao.disabled = false;
  }
  if (janelaInstalar.open) return; // carregou-se logo a seguir noutro botão, que respondeu primeiro
  fecharConvite();
  for (const el of janelaInstalar.querySelectorAll('[data-t]')) el.dataset.app = app;
  aplicarTextos();
  if (cfg) mostrarLink(app, cfg);
  else ligarAoNuvio(codigo);
  janelaInstalar.showModal();
}
for (const b of document.querySelectorAll('[data-instalar]')) b.addEventListener('click', () => instalar(b.dataset.instalar, b));
for (const b of janelaInstalar.querySelectorAll('[data-fechar]')) b.addEventListener('click', () => janelaInstalar.close());

let vezDaJanela = 0; // muda quando ela se fecha: quem estava à espera do código desiste
janelaInstalar.addEventListener('close', () => { vezDaJanela += 1; });

// No Nuvio, a extensão tem uma sessão só dela: cada chave de renovar serve uma vez, e se
// usasse a deste navegador, estragavam-na um ao outro. Confirma-se com outro código, e é o
// servidor que fica com ela.
async function ligarAoNuvio(codigo) {
  const { perfil } = contas.nuvio;
  const esta = vezDaJanela;
  const desistiu = () => esta !== vezDaJanela;
  $('#instalar-ligar').hidden = false;
  $('#instalar-link').hidden = true;
  let sessao = null;
  try {
    // O código dura uns minutos: se acabar com a janela aberta, mostra-se outro.
    for (let vez = 0; vez < 3 && !sessao && !desistiu(); vez++) {
      if (vez) codigo = await codigoDaExtensao();
      $('#instalar-codigo').textContent = codigo.codigo;
      $('#instalar-confirmar').href = codigo.link;
      sessao = await esperarConfirmacao(codigo, desistiu);
    }
    if (sessao) {
      const cfg = await pedirLink({ nuvio: { ...sessao, perfil } });
      lembrarLink(cfg, perfil);
      if (!desistiu()) mostrarLink('nuvio', cfg);
    } else if (!desistiu()) janelaInstalar.close();
  } catch {
    if (sessao) terminarNuvio(sessao);
    if (desistiu()) return;
    janelaInstalar.close();
    alert(t.erro_instalar);
  }
}

let linkAberto = null;
function mostrarLink(app, cfg) {
  linkAberto = cfg;
  $('#instalar-ligar').hidden = true;
  $('#instalar-link').hidden = false;
  const url = `${location.origin}/${cfg}/manifest.json`;
  $('#instalar-url').value = url;
  $('#instalar-abrir').href = url.replace(/^https?:/, `${app}:`);
  // As aplicações trocam stremio:// e nuvio:// por https://, que não existe num endereço
  // local: aqui só serve copiar o link. No Stremio, cola-se na pesquisa das extensões.
  const local = location.protocol === 'http:';
  $('#instalar-abrir').hidden = local;
  $('#instalar-local').hidden = !local || app === 'nuvio';
  $('#instalar-cuidado').hidden = eDemo(cfg);
  $('#instalar-desligar').hidden = app !== 'nuvio';
}

// A do Nuvio pode desligar-se: a sessão dela termina e o servidor esquece-a.
$('#instalar-desligar').addEventListener('click', async (evento) => {
  const botao = evento.currentTarget;
  if (!confirm(t.desligar_aviso)) return;
  botao.disabled = true;
  try {
    await aoServidor('desligar', { cfg: linkAberto });
  } catch {
    alert(textosDe('nuvio').erro_ligacao);
    return;
  } finally {
    botao.disabled = false;
  }
  janelaInstalar.close();
  if (estado.modo !== 'extensao') {
    lembrarLink(null);
    return;
  }
  history.replaceState(null, '', '/'); // esta página lia o histórico por esse link
  carregarContas();
});

// O convite para a instalar aparece ao fim de 2 minutos com o painel à vista (e nenhuma janela
// aberta por cima). Trocar de conta esconde-o só enquanto a outra não abre; depois de respondido,
// não volta a este navegador: fica o botão do rodapé. Quem veio pelo "Configurar" já a tem.
const ESPERA_CONVITE = 120; // segundos
let segundosNoPainel = 0;
const contarTempo = setInterval(() => {
  if (document.hidden || !aplicacoes().length || estado.modo === 'extensao') return;
  segundosNoPainel += 1;
  if (segundosNoPainel >= ESPERA_CONVITE && !document.querySelector('dialog[open]')) $('#convite').hidden = false;
}, 1000);
if (guardado.ler(CHAVE_CONVITE)) clearInterval(contarTempo);

function fecharConvite() {
  clearInterval(contarTempo);
  $('#convite').hidden = true;
  guardado.escrever(CHAVE_CONVITE, true);
}
$('#convite-fechar').addEventListener('click', fecharConvite);
$('#convite').addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharConvite(); });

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
  const url = `${location.origin}/#${criarPartilha(ultimoLido, {
    metas: ultimasMetas, fuso: FUSO, modo: origem(), nome: $('#partilhar-nome').value,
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
} else if (cfgDaExtensao) {
  estado = { modo: 'extensao', conta: cfgDaExtensao.startsWith('nuvio-') ? 'nuvio' : 'stremio', cfg: cfgDaExtensao };
  carregarDoServidor(cfgDaExtensao);
} else {
  carregarContas();
}
