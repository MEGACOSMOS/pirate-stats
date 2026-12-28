// A retrospetiva do ano: uma sequência de ecrãs, como uma história. Cada ecrã diz
// uma só coisa, em palavras de todos os dias e com as capas do que se viu: quantos
// filmes e episódios, o género, o filme e a série mais vistos, e o perfil (o único
// com um gráfico; os outros ficam no painel). Os números vêm de retrospetiva() (estatisticas.js);
// aqui só se desenha.

import { posterDe } from '/estatisticas.js';

const FUNDO = '#121214';
const APAGADO = '#3d3858';
const DESTAQUE = '#8f84ea';
const SERIE = '#e76624';
const GRELHA = 'rgba(255,255,255,0.14)';
const TINTA = '#f4f4f5';
const TINTA_2 = '#a1a1aa';

let ctx = null; // { textos(), esc, link(filme), tituloAbrir(filme), bolinha(filme) }
let janela;
let palco;
let barras;
let dados = null;
let opcoes = {};
let ecras = [];
let atual = 0;
let noHistorico = false;

const $ = (s) => document.querySelector(s);
const t = () => ctx.textos();
const esc = (x) => ctx.esc(x);
const maiuscula = (x) => x.charAt(0).toUpperCase() + x.slice(1);
const poster = (f) => f.poster || (/^tt\d+$/.test(f.id) ? posterDe(f.id) : '');
const semMovimento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ——— Abrir, fechar e andar entre ecrãs ———

export function prepararRetrospetiva(contexto) {
  ctx = contexto;
  janela = $('#janela-retro');
  palco = $('#retro-palco');
  barras = $('#retro-barras');

  $('#retro-fechar').addEventListener('click', fechar);
  $('#retro-ant').addEventListener('click', () => ir(atual - 1));
  $('#retro-seg').addEventListener('click', () => ir(atual + 1));
  janela.addEventListener('cancel', (e) => { e.preventDefault(); fechar(); }); // tecla Esc
  janela.addEventListener('close', () => document.documentElement.classList.remove('pagina-aberta'));
  janela.addEventListener('keydown', (e) => {
    if (e.target.closest('input, select, textarea, summary')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); ir(atual + 1); }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); ir(atual - 1); }
  });
  addEventListener('popstate', () => {
    noHistorico = false;
    if (janela.open) janela.close();
  });

  // Tocar à esquerda volta atrás, no resto avança; deslizar também muda de ecrã.
  // Nos botões e nas ligações, tocar é para eles.
  let inicio = null;
  palco.addEventListener('pointerdown', (e) => { inicio = { x: e.clientX, y: e.clientY }; });
  palco.addEventListener('pointerup', (e) => {
    if (!inicio) return;
    const dx = e.clientX - inicio.x;
    const dy = e.clientY - inicio.y;
    inicio = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { ir(atual + (dx < 0 ? 1 : -1)); return; }
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) return;
    if (e.target.closest('button, a')) return;
    ir(atual + (e.clientX < innerWidth * 0.28 ? -1 : 1));
  });
}

export function abrirRetrospetiva(r, op = {}) {
  dados = r;
  opcoes = op;
  if (!janela.open) {
    document.documentElement.classList.add('pagina-aberta');
    janela.showModal();
    // Numa página partilhada, os dados vão depois do "#" (partilhar.js): o endereço fica como está.
    history.pushState({ retrospetiva: true }, '', location.hash.startsWith('#p=') ? location.href : '#retrospetiva');
    noHistorico = true;
  }
  montar();
}

function fechar() {
  if (noHistorico) {
    noHistorico = false;
    history.back(); // o popstate fecha a janela
  } else if (janela.open) janela.close();
}

// Desenha todos os ecrãs e mostra o primeiro.
function montar() {
  const tt = t();
  ecras = construirEcras(dados);
  palco.innerHTML = ecras.map((e, n) => `<section class="retro-ecra" data-tom="${e.tom}" data-n="${n}"
    aria-roledescription="${esc(tt.retro_ecra_papel)}" aria-label="${esc(tt.retro_ecra(n + 1, ecras.length))}">${e.html}</section>`).join('');
  barras.innerHTML = ecras.map((_, n) => `<button type="button" data-ir="${n}" aria-label="${esc(tt.retro_ecra(n + 1, ecras.length))}"><i></i></button>`).join('');
  for (const b of barras.querySelectorAll('[data-ir]')) b.addEventListener('click', () => ir(Number(b.dataset.ir)));
  for (const b of palco.querySelectorAll('[data-acao="descarregar"]')) b.addEventListener('click', descarregarImagem);
  for (const b of palco.querySelectorAll('[data-acao="de-novo"]')) b.addEventListener('click', () => ir(0));
  $('#retro-ant').setAttribute('aria-label', tt.retro_anterior);
  $('#retro-seg').setAttribute('aria-label', tt.retro_seguinte);
  $('#retro-fechar').setAttribute('aria-label', tt.retro_fechar);
  atual = -1;
  ir(0);
}

function ir(i) {
  if (i < 0 || i >= ecras.length || i === atual) return;
  atual = i;
  palco.querySelectorAll('.retro-ecra').forEach((s, n) => s.classList.toggle('ativo', n === i));
  barras.querySelectorAll('[data-ir]').forEach((b, n) => {
    b.classList.toggle('feito', n < i);
    b.classList.toggle('agora', n === i);
    b.setAttribute('aria-current', n === i ? 'step' : 'false');
  });
  janela.dataset.tom = ecras[i].tom;
  $('#retro-ant').disabled = i === 0;
  $('#retro-seg').disabled = i === ecras.length - 1;
  palco.scrollTop = 0;
  contarAte(palco.querySelector('.retro-ecra.ativo'));
}

// Os números grandes contam até ao valor quando o ecrã aparece.
function contarAte(secao) {
  for (const el of secao.querySelectorAll('[data-contar]')) {
    const fim = Number(el.dataset.contar);
    if (semMovimento() || fim < 2) { el.textContent = t().numero(fim); continue; }
    const t0 = performance.now();
    const passo = (agora) => {
      const p = Math.min(1, (agora - t0) / 1100);
      el.textContent = t().numero(fim * (1 - (1 - p) ** 3));
      if (p < 1 && secao.classList.contains('ativo')) requestAnimationFrame(passo);
      else el.textContent = t().numero(fim);
    };
    requestAnimationFrame(passo);
  }
}

// ——— Os ecrãs ———

const horasDe = (r) => Math.round(r.minutos / 60);
// "34 filmes e 128 episódios" (ou só um dos dois).
export function numerosDoAno(tt, filmes, episodios) {
  if (filmes && episodios) return tt.e_tambem(tt.filmes(filmes), tt.episodios(episodios));
  return episodios ? tt.episodios(episodios) : tt.filmes(filmes);
}
const vistoVezes = (f) => maiuscula(t().visto_vezes(t().vezes(f.vezes)));

function construirEcras(r) {
  const tt = t();
  const lista = [];
  const horas = horasDe(r);
  const comCapa = [...r.series, ...[...r.filmes].reverse()].filter(poster);

  // 1. A capa: uma parede de capas do que se viu no ano.
  const parede = comCapa.length ? Array.from({ length: 36 }, (_, i) => comCapa[i % Math.min(30, comCapa.length)]) : [];
  lista.push({
    tom: 'violeta',
    html: `<div class="retro-parede" aria-hidden="true">${parede.map((f, i) => `<img src="${esc(poster(f))}" alt="" loading="lazy" style="--i:${i}" onerror="this.style.visibility='hidden'">`).join('')}</div>
      <div class="retro-capa">
        <p class="retro-pre surgir">${esc(opcoes.nome ? tt.retro_capa_ola(opcoes.nome) : tt.retro_capa_pre)}</p>
        <h2 class="retro-ano surgir" style="--a:1">${r.ano}</h2>
        <p class="retro-grande surgir" style="--a:2">${esc(tt.retro_capa_titulo)}</p>
        <p class="retro-dica-nav surgir" style="--a:5">${esc(tt.retro_como_andar)}</p>
      </div>`,
  });

  // 2. Os números: filmes e episódios lado a lado, e as horas.
  const numeros = [r.total && [r.total, tt.filme_palavra(r.total)], r.episodios && [r.episodios, tt.episodio_palavra(r.episodios)]].filter(Boolean);
  const dias = Math.round(horas / 24);
  lista.push({
    tom: 'azul',
    html: `<p class="retro-pre surgir">${esc(tt.retro_total_pre(r.ano))}</p>
      <div class="retro-numeros">${numeros.map(([n, palavra], i) => `<h2 class="retro-numero surgir" style="--a:${1 + i}"><span data-contar="${n}">${tt.numero(n)}</span> <small>${esc(palavra)}</small></h2>`).join('')}</div>
      ${horas ? `<p class="retro-sub surgir" style="--a:3">${esc([tt.retro_ao_todo(`${tt.numero(horas)} ${tt.retro_horas_palavra(horas)}`), dias > 1 && tt.t_dias_seguidos(tt.numero(dias))].filter(Boolean).join(' · '))}</p>` : ''}
      ${filaDeCapas([...r.series.slice(0, 3), ...r.top], 4)}
      ${opcoes.notaSeries && r.episodios ? `<p class="retro-rodape surgir" style="--a:6">${esc(tt.retro_nota_series)}</p>` : ''}`,
  });

  // 3. O género mais visto.
  const g = r.generos[0];
  if (g) {
    lista.push({
      tom: 'laranja',
      html: `<p class="retro-pre surgir">${esc(tt.retro_generos_pre)}</p>
        <h2 class="retro-destaque surgir" style="--a:1">${esc(tt.genero(g.nome))}</h2>
        <p class="retro-sub surgir" style="--a:2">${esc([g.filmes.length && tt.filmes(g.filmes.length), g.series.length && tt.series(g.series.length)].filter(Boolean).reduce((a, b) => tt.e_tambem(a, b)))}</p>
        ${filaDeCapas([...g.series.slice(0, 2), ...r.top.filter((f) => g.filmes.includes(f)), ...g.filmes.filter((f) => !r.top.includes(f))], 3)}`,
    });
  }

  // 4 e 5. O filme mais visto (só se algum foi visto mais do que uma vez) e a série.
  if (r.maisVistos.length) lista.push({ tom: 'magenta', html: podio(tt.retro_filme_pre, r.maisVistos, vistoVezes) });
  if (r.series.length) lista.push({ tom: 'verde', html: podio(tt.retro_serie_pre, r.series.slice(0, 4), (s) => tt.episodios(s.episodiosAno)) });

  // 6. O perfil de quem vê, com o gráfico que mostra quanto há de cada um.
  if (r.perfil) {
    lista.push({
      tom: 'noite',
      html: `<p class="retro-pre surgir">${esc(tt.retro_perfil_pre)}</p>
        <h2 class="retro-destaque surgir" style="--a:1">${esc(tt[`retro_p_${r.perfil}`])}</h2>
        <p class="retro-sub surgir" style="--a:2">${esc(tt[`retro_p_${r.perfil}_nota`])}</p>
        ${graficoPerfil(r)}`,
    });
  }

  // 7. O resumo, para guardar como imagem.
  lista.push({ tom: 'violeta', html: resumoHtml(r) });
  return lista;
}

// O nome fica por baixo da capa: só se vê se a imagem não carregar. Por cima, a bolinha de
// filme ou de série, como no painel.
const capaGrande = (f) => `<span class="retro-capa-filme"><span>${esc(f.nome)}</span>${poster(f) ? `<img src="${esc(poster(f))}" alt="" loading="lazy" onerror="this.remove()">` : ''}${ctx.bolinha(f)}</span>`;
const capaPequena = (f) => `<span class="retro-capa-mini">${poster(f) ? `<img src="${esc(poster(f))}" alt="" loading="lazy" onerror="this.remove()">` : ''}${ctx.bolinha(f)}</span>`;

// Até 6 capas numa fila, só para ilustrar.
function filaDeCapas(lista, atraso) {
  const capas = lista.filter(poster).slice(0, 6);
  return capas.length ? `<div class="retro-fila" aria-hidden="true">${capas.map((f, i) => `<span class="surgir" style="--a:${atraso + i * 0.5}">${capaGrande(f)}</span>`).join('')}</div>` : '';
}

// O primeiro em grande e os seguintes numa lista curta. Cada um abre na sua app.
function podio(titulo, lista, detalhe) {
  const [f, ...resto] = lista;
  return `<p class="retro-pre surgir">${esc(titulo)}</p>
    <div class="retro-top">
      <a class="retro-top-1 surgir" style="--a:1" href="${esc(ctx.link(f))}" title="${esc(ctx.tituloAbrir(f))}">${capaGrande(f)}
        <span class="retro-top-nome">${esc(f.nome)}</span><span class="retro-top-porque">${esc(detalhe(f))}</span></a>
      ${resto.length ? `<ol class="retro-top-resto">${resto.map((x, i) => `<li class="surgir" style="--a:${2 + i}">
        <a href="${esc(ctx.link(x))}" title="${esc(ctx.tituloAbrir(x))}"><b>${i + 2}</b>${capaPequena(x)}<span>${esc(x.nome)}<small>${esc(detalhe(x))}</small></span></a></li>`).join('')}</ol>` : ''}
    </div>`;
}

// O gráfico do perfil: um bico por perfil, tanto mais longe do centro quanto mais há
// dele. O tamanho sai do espaço que os nomes deixam, que muda com a língua e o ecrã.
function graficoPerfil(r) {
  const tt = t();
  const estreito = innerWidth < 480;
  const LETRA = estreito ? 12.5 : 14;
  const LINHA = LETRA * 1.2;
  const FOLGA = 12; // entre o bico e o nome
  const TOPO = 1.5; // daí para cima já não cresce
  const c = Math.min(innerWidth - 40, 620) / 2;
  const angulos = r.tracos.map((_, i) => (i / r.tracos.length) * Math.PI * 2);
  const medida = document.createElement('canvas').getContext('2d');
  medida.font = `700 ${LETRA}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

  // Os nomes, partidos em linhas curtas (nos espaços e nos hífenes).
  const nomes = r.tracos.map(({ nome }, i) => {
    const linhas = [];
    for (const parte of tt[`retro_p_${nome}`].match(/[^\s-]+-?/g)) {
      const ultima = linhas[linhas.length - 1];
      const junto = ultima && `${ultima}${ultima.endsWith('-') ? '' : ' '}${parte}`;
      if (junto && junto.length <= (estreito ? 11 : 13)) linhas[linhas.length - 1] = junto;
      else linhas.push(parte);
    }
    return { linhas, largura: Math.max(...linhas.map((l) => medida.measureText(l).width)) + 2, seno: Math.sin(angulos[i]), cosseno: Math.cos(angulos[i]) };
  });
  // Só os nomes dos lados tiram espaço ao gráfico: o de cima e os de baixo ficam fora dele.
  const R = nomes.reduce((raio, n, i) => (i && n.cosseno > 0 ? Math.min(raio, (c - n.largura) / Math.abs(n.seno) - FOLGA) : raio),
    Math.min(150, Math.max(90, innerHeight * 0.17)));
  const cy = nomes[0].linhas.length * LINHA + FOLGA + R;
  for (const [i, n] of nomes.entries()) {
    const alto = (n.linhas.length - 1) * LINHA;
    const lado = i === 0 ? 0 : Math.sign(n.seno);
    n.ancora = ['end', 'middle', 'start'][lado + 1];
    if (lado === 0) { n.x = c; n.y = cy - R - FOLGA - alto; }
    else if (n.cosseno > 0) { n.x = c + (R + FOLGA) * n.seno; n.y = cy - (R + FOLGA) * n.cosseno + LETRA / 3 - alto / 2; }
    else { n.x = c + lado * Math.max(5, Math.min(R * Math.abs(n.seno), c - n.largura)); n.y = cy - R * n.cosseno + FOLGA + LETRA * 0.8; }
    n.esquerda = n.x - n.largura * [1, 0.5, 0][lado + 1];
    n.fundo = n.y + alto + LETRA * 0.4;
  }
  // Recortado à volta dos nomes, para encostar à esquerda como o resto do ecrã.
  const x0 = Math.floor(Math.min(...nomes.map((n) => n.esquerda)));
  const w = Math.ceil(Math.max(...nomes.map((n) => n.esquerda + n.largura))) - x0;
  const h = Math.ceil(Math.max(...nomes.map((n) => n.fundo)));

  const arred = (x) => Math.round(x * 10) / 10;
  const ponto = (i, v) => [arred(c + R * v * nomes[i].seno), arred(cy - R * v * nomes[i].cosseno)];
  const poligono = (valor) => r.tracos.map((x, i) => ponto(i, valor(x)).join(',')).join(' ');
  const valor = (x) => Math.min(TOPO, x.valor) / TOPO;
  const forte = (i) => r.tracos[i].nome === r.perfil;
  const porOrdem = [...r.tracos].sort((a, b) => b.valor - a.valor).map((x) => tt[`retro_p_${x.nome}`]);

  return `<div class="retro-radar surgir" style="--a:3"><svg viewBox="${x0} 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(`${tt.retro_perfil_pre}: ${porOrdem.join(', ')}`)}">
      ${[1 / 3, 2 / 3, 1].map((v) => `<polygon points="${poligono(() => v)}" fill="none" stroke="${GRELHA}"/>`).join('')}
      ${nomes.map((_, i) => `<line x1="${c}" y1="${arred(cy)}" x2="${ponto(i, 1)[0]}" y2="${ponto(i, 1)[1]}" stroke="${GRELHA}"/>`).join('')}
      <polygon points="${poligono(valor)}" fill="${DESTAQUE}" fill-opacity="0.35" stroke="${DESTAQUE}" stroke-width="2.5" stroke-linejoin="round"/>
      ${r.tracos.map((x, i) => `<circle cx="${ponto(i, valor(x))[0]}" cy="${ponto(i, valor(x))[1]}" r="${forte(i) ? 7 : 4.5}" fill="${forte(i) ? '#ff8fc0' : DESTAQUE}" stroke="${FUNDO}" stroke-width="2"/>`).join('')}
      ${nomes.map((n, i) => `<text text-anchor="${n.ancora}" font-size="${LETRA}"${forte(i) ? ' class="forte"' : ''}>${n.linhas.map((l, j) => `<tspan x="${arred(n.x)}" y="${arred(n.y + j * LINHA)}">${esc(l)}</tspan>`).join('')}</text>`).join('')}
    </svg></div>
    <p class="retro-rodape surgir" style="--a:4">${esc(tt.retro_perfil_grafico)}</p>`;
}

// O que vai no resumo (no ecrã e na imagem): os números e os mais vistos.
function resumo(r) {
  const tt = t();
  const horas = horasDe(r);
  return {
    numeros: [
      r.total && [tt.numero(r.total), tt.filme_palavra(r.total)],
      r.episodios && [tt.numero(r.episodios), tt.episodio_palavra(r.episodios)],
      horas && [tt.numero(horas), tt.retro_horas_palavra(horas)],
    ].filter(Boolean),
    genero: r.generos[0] && [tt.retro_c_genero, tt.genero(r.generos[0].nome)],
    capas: [
      r.maisVistos[0] && [tt.retro_c_filme, r.maisVistos[0], vistoVezes(r.maisVistos[0])],
      r.series[0] && [tt.retro_c_serie, r.series[0], tt.episodios(r.series[0].episodiosAno)],
    ].filter(Boolean),
    perfil: r.perfil && [tt.retro_perfil_pre, tt[`retro_p_${r.perfil}`]],
  };
}

function resumoHtml(r) {
  const tt = t();
  const { numeros, genero, capas, perfil } = resumo(r);
  return `<div class="retro-resumo surgir">
      <div class="retro-resumo-topo"><span class="retro-resumo-marca">Pirate Stats</span><span class="retro-resumo-ano">${r.ano}</span></div>
      <div class="retro-resumo-numeros">${numeros.map(([n, palavra]) => `<div><strong>${esc(n)}</strong><span>${esc(palavra)}</span></div>`).join('')}</div>
      ${capas.length ? `<div class="retro-resumo-capas">${capas.map(([rotulo, f, detalhe]) => `<div>${capaGrande(f)}<span class="retro-resumo-rotulo">${esc(rotulo)}</span><strong>${esc(f.nome)}</strong><span class="retro-resumo-rotulo">${esc(detalhe)}</span></div>`).join('')}</div>` : ''}
      <dl class="retro-resumo-linhas">${[genero, perfil].filter(Boolean).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    </div>
    <div class="retro-acoes surgir" style="--a:2">
      <button class="botao" type="button" data-acao="descarregar">${esc(tt.retro_descarregar)}</button>
      <button class="botao fantasma" type="button" data-acao="de-novo">${esc(tt.retro_de_novo)}</button>
    </div>`;
}

// ——— A imagem para guardar (desenhada num canvas, 1080 × 1350) ———

// As capas do IMDb vêm do próprio site (/capa/…), porque o servidor das capas não
// deixa usá-las num canvas; as outras, se deixarem.
function carregarCapa(f) {
  const endereco = /^tt\d+$/.test(f.id) ? `/capa/${f.id}` : poster(f);
  if (!endereco) return Promise.resolve(null);
  return new Promise((ok) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    const desistir = setTimeout(() => ok(null), 4000);
    i.onload = () => { clearTimeout(desistir); ok(i); };
    i.onerror = () => { clearTimeout(desistir); ok(null); };
    i.src = endereco;
  });
}

export async function desenharImagem(r) {
  const tt = t();
  const W = 1080;
  const H = 1350;
  const M = 80; // margem
  const tela = document.createElement('canvas');
  tela.width = W;
  tela.height = H;
  const g = tela.getContext('2d');
  const letra = (peso, tamanho) => `${peso} ${tamanho}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  // Uma linha de texto: encolhe até caber e, se nem assim, corta com "…".
  const escrever = (texto, x, y, largura, { peso = 600, tamanho = 28, minimo = tamanho, cor = TINTA } = {}) => {
    let s = String(texto);
    let n = tamanho;
    g.fillStyle = cor;
    g.font = letra(peso, n);
    while (n > minimo && g.measureText(s).width > largura) { n -= 2; g.font = letra(peso, n); }
    if (g.measureText(s).width > largura) {
      while (s.length > 1 && g.measureText(`${s}…`).width > largura) s = s.slice(0, -1);
      s += '…';
    }
    g.fillText(s, x, y);
  };

  g.fillStyle = FUNDO;
  g.fillRect(0, 0, W, H);
  for (const [x, y, raio, cor] of [[120, 80, 620, 'rgba(124,92,240,0.55)'], [1000, 1300, 700, 'rgba(231,102,36,0.35)'], [1000, 200, 420, 'rgba(226,77,139,0.25)']]) {
    const grad = g.createRadialGradient(x, y, 0, x, y, raio);
    grad.addColorStop(0, cor);
    grad.addColorStop(1, 'rgba(18,18,20,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
  }

  escrever('Pirate Stats', M, 104, 400, { peso: 700, tamanho: 34, cor: TINTA_2 });
  g.textAlign = 'right';
  escrever('piratestats.stream', W - M, 104, 400, { cor: TINTA_2 });
  g.textAlign = 'left';
  escrever(r.ano, M - 8, 280, W, { peso: 800, tamanho: 200 });
  escrever(tt.retro_capa_titulo, M, 342, W - 2 * M, { peso: 700, tamanho: 42, minimo: 30 });

  // Os números, lado a lado.
  const { numeros, genero, capas, perfil } = resumo(r);
  const coluna = (W - 2 * M) / Math.max(2, numeros.length);
  numeros.forEach(([n, palavra], i) => {
    escrever(n, M + i * coluna, 486, coluna - 24, { peso: 800, tamanho: 96, minimo: 48 });
    escrever(palavra, M + i * coluna, 530, coluna - 24, { tamanho: 32, minimo: 24, cor: TINTA_2 });
  });

  // O filme e a série mais vistos, com as capas. Sem nenhum, as linhas sobem.
  const imagens = await Promise.all(capas.map(([, f]) => carregarCapa(f)));
  const LC = 270;
  const HC = 405;
  capas.forEach(([rotulo, f, detalhe], i) => {
    const x = M + i * 480;
    const y = 590;
    g.save();
    g.beginPath();
    g.roundRect(x, y, LC, HC, 24);
    g.clip();
    g.fillStyle = APAGADO;
    g.fillRect(x, y, LC, HC);
    if (imagens[i]) g.drawImage(imagens[i], x, y, LC, HC);
    g.restore();
    g.fillStyle = f.tipo === 'series' ? SERIE : DESTAQUE;
    g.beginPath();
    g.arc(x + LC - 31, y + 31, 15, 0, 2 * Math.PI);
    g.fill();
    escrever(rotulo, x, y + HC + 44, 440, { tamanho: 26, cor: TINTA_2 });
    escrever(f.nome, x, y + HC + 88, 440, { peso: 800, tamanho: 38, minimo: 28 });
    escrever(detalhe, x, y + HC + 126, 440, { tamanho: 26, cor: TINTA_2 });
  });
  const yLinhas = capas.length ? 1212 : 680;
  [genero, perfil].filter(Boolean).forEach(([k, v], i) => {
    const x = M + i * 480;
    escrever(k, x, yLinhas, 440, { tamanho: 26, cor: TINTA_2 });
    escrever(v, x, yLinhas + 48, 440, { peso: 800, tamanho: 40, minimo: 28 });
  });
  return tela;
}

async function descarregarImagem() {
  const tela = await desenharImagem(dados);
  tela.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pirate-stats-${dados.ano}.png`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');
}
