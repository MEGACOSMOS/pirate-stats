// A retrospetiva do ano: uma sequência de ecrãs, como uma história, com os
// números do ano em gráficos. Os números vêm de retrospetiva() (estatisticas.js);
// aqui só se desenha. Os gráficos são SVG feito à mão, como o resto do painel
// (sem bibliotecas), desenhados ao tamanho real do ecrã para as letras não
// encolherem no telemóvel.
//
// Cores, todas validadas no fundo escuro destes ecrãs (contraste e daltonismo):
// - categóricas (os géneros), sempre por esta ordem;
// - sequencial (calendário e relógio), um só tom do escuro para o claro;
// - um destaque para as séries únicas, e cinza para a comparação.

import { posterDe } from '/estatisticas.js';

const FUNDO = '#121214';
const CORES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b'];
const CALOR = ['rgba(255,255,255,0.07)', '#1757ac', '#257de0', '#519ced', '#9dc8f7'];
const DESTAQUE = '#9887ef';
const APAGADO = '#3d3858';
const CINZA = '#8b8b93';
const TINTA = '#f4f4f5';
const TINTA_2 = '#a1a1aa';
const GRELHA = 'rgba(255,255,255,0.09)';
const DIA = 86400000;

let ctx = null; // { textos(), esc, link(filme), tituloAbrir(filme) }
let janela;
let palco;
let barras;
let dica;
let dados = null;
let opcoes = {};
let ecras = [];
let atual = 0;
let noHistorico = false;

const $ = (s) => document.querySelector(s);
const t = () => ctx.textos();
const esc = (x) => ctx.esc(x);
const arred = (n) => Math.round(n * 10) / 10;
const poster = (f) => f.poster || (/^tt\d+$/.test(f.id) ? posterDe(f.id) : '');
const semMovimento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ——— Abrir, fechar e andar entre ecrãs ———

export function prepararRetrospetiva(contexto) {
  ctx = contexto;
  janela = $('#janela-retro');
  palco = $('#retro-palco');
  barras = $('#retro-barras');
  dica = $('#retro-dica');

  $('#retro-fechar').addEventListener('click', fechar);
  $('#retro-ant').addEventListener('click', () => ir(atual - 1));
  $('#retro-seg').addEventListener('click', () => ir(atual + 1));
  janela.addEventListener('cancel', (e) => { e.preventDefault(); fechar(); }); // tecla Esc
  janela.addEventListener('close', () => {
    document.documentElement.classList.remove('pagina-aberta');
    esconderDica();
  });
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
  // Nos gráficos, botões e ligações, tocar é para eles.
  let inicio = null;
  palco.addEventListener('pointerdown', (e) => { inicio = { x: e.clientX, y: e.clientY }; });
  palco.addEventListener('pointerup', (e) => {
    if (!inicio) return;
    const dx = e.clientX - inicio.x;
    const dy = e.clientY - inicio.y;
    inicio = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { ir(atual + (dx < 0 ? 1 : -1)); return; }
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) return;
    if (e.target.closest('.grafico, button, a, details, .nao-avancar')) return;
    ir(atual + (e.clientX < innerWidth * 0.28 ? -1 : 1));
  });

  let espera = null;
  addEventListener('resize', () => {
    if (!janela.open) return;
    clearTimeout(espera);
    espera = setTimeout(() => montar(atual), 200);
  });
}

export function abrirRetrospetiva(r, op = {}) {
  dados = r;
  opcoes = op;
  if (!janela.open) {
    document.documentElement.classList.add('pagina-aberta');
    janela.showModal();
    history.pushState({ retrospetiva: true }, '', '#retrospetiva');
    noHistorico = true;
  }
  montar(0);
}

function fechar() {
  if (noHistorico) {
    noHistorico = false;
    history.back(); // o popstate fecha a janela
  } else if (janela.open) janela.close();
}

// Desenha todos os ecrãs à largura atual e mostra o ecrã i.
function montar(i) {
  const tt = t();
  // As margens são as de .retro-ecra (estilo.css): 76 px para as setas, 20 px no telemóvel.
  const largura = Math.min(palco.clientWidth - (innerWidth > 700 ? 152 : 40), 900);
  const altura = Math.max(220, Math.min(400, innerHeight - 360));
  ecras = construirEcras(dados, { w: largura, h: altura });
  palco.innerHTML = ecras.map((e, n) => `<section class="retro-ecra" data-tom="${e.tom}" data-n="${n}"
    aria-roledescription="${esc(tt.retro_ecra_papel)}" aria-label="${esc(tt.retro_ecra(n + 1, ecras.length))}">${e.html}</section>`).join('');
  barras.innerHTML = ecras.map((_, n) => `<button type="button" data-ir="${n}" aria-label="${esc(tt.retro_ecra(n + 1, ecras.length))}"><i></i></button>`).join('');
  for (const b of barras.querySelectorAll('[data-ir]')) b.addEventListener('click', () => ir(Number(b.dataset.ir)));
  palco.querySelectorAll('.retro-ecra').forEach((s, n) => ecras[n].ligar?.(s));
  for (const b of palco.querySelectorAll('[data-acao="descarregar"]')) b.addEventListener('click', descarregarImagem);
  for (const b of palco.querySelectorAll('[data-acao="de-novo"]')) b.addEventListener('click', () => ir(0));
  $('#retro-ant').setAttribute('aria-label', tt.retro_anterior);
  $('#retro-seg').setAttribute('aria-label', tt.retro_seguinte);
  $('#retro-fechar').setAttribute('aria-label', tt.retro_fechar);
  atual = -1;
  ir(Math.min(i, ecras.length - 1));
}

function ir(i) {
  if (i < 0 || i >= ecras.length || i === atual) return;
  atual = i;
  esconderDica();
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

// ——— Dicas (dentro da janela, que fica por cima de tudo) ———

function mostrarDica(html, x, y) {
  dica.innerHTML = html;
  dica.hidden = false;
  const c = dica.getBoundingClientRect();
  const left = Math.min(Math.max(8, x - c.width / 2), innerWidth - c.width - 8);
  let top = y - c.height - 14;
  if (top < 8) top = y + 18;
  dica.style.left = `${left}px`;
  dica.style.top = `${top}px`;
}
function esconderDica() { if (dica) dica.hidden = true; }

// Uma dica por marca (delegada: um calendário tem 365 quadrados).
function ligarMarcas(el, seletor, conteudo) {
  el.addEventListener('pointerover', (e) => {
    const m = e.target.closest(seletor);
    if (!m || !el.contains(m)) return;
    const r = m.getBoundingClientRect();
    mostrarDica(conteudo(m), r.left + r.width / 2, r.top);
  });
  el.addEventListener('pointerout', (e) => { if (e.target.closest(seletor)) esconderDica(); });
}

function pontoSvg(svg, e) {
  const p = svg.createSVGPoint();
  p.x = e.clientX;
  p.y = e.clientY;
  return p.matrixTransform(svg.getScreenCTM().inverse());
}

const listaFilmes = (filmes, max = 4) => {
  const nomes = filmes.map((f) => f.nome);
  return nomes.length ? `<br>${esc(nomes.slice(0, max).join(', '))}${nomes.length > max ? esc(t().e_mais(nomes.length - max)) : ''}` : '';
};

// A versão em tabela de cada gráfico (para leitores de ecrã e para ler os números).
function tabela(cabecalho, linhas) {
  return `<details class="retro-tabela nao-avancar"><summary>${esc(t().ver_tabela)}</summary><div class="tabela-rolar"><table>
    <thead><tr>${cabecalho.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${linhas.map((l) => `<tr>${l.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div></details>`;
}

// Marcas "redondas" num eixo: 0, 5, 10… (como no painel).
function escala(max) {
  if (max <= 0) return { passo: 1, topo: 1 };
  const bruto = max / 4;
  const pot = 10 ** Math.floor(Math.log10(bruto));
  const passo = Math.max(1, Math.ceil([1, 2, 2.5, 5, 10].map((m) => m * pot).find((p) => p >= bruto)));
  return { passo, topo: Math.ceil(max / passo) * passo };
}

const svgAbrir = (w, h, rotulo, extra = '') => `<svg class="retro-svg" viewBox="0 0 ${arred(w)} ${arred(h)}" width="${arred(w)}" height="${arred(h)}"
  role="img" aria-label="${esc(rotulo)}" ${extra}>`;

// ——— Os ecrãs ———

function construirEcras(r, area) {
  const tt = t();
  const lista = [];
  const horas = Math.round(r.minutos / 60);
  const nota = `<p class="retro-rodape">${esc([tt.retro_ultima_vez, r.emLote && tt.sem_data_aviso(tt.filmes(r.emLote), r.emLote).trim()].filter(Boolean).join(' '))}</p>`;

  // 1. A capa: uma parede de capas dos filmes do ano.
  const capas = r.filmes.filter((f) => poster(f)).slice(-30).reverse();
  const parede = capas.length ? Array.from({ length: 36 }, (_, i) => capas[i % capas.length]) : [];
  lista.push({
    tom: 'violeta',
    html: `<div class="retro-parede" aria-hidden="true">${parede.map((f, i) => `<img src="${esc(poster(f))}" alt="" loading="lazy" style="--i:${i}" onerror="this.style.visibility='hidden'">`).join('')}</div>
      <div class="retro-capa">
        <p class="retro-pre surgir">${esc(opcoes.nome ? tt.retro_capa_ola(opcoes.nome) : tt.retro_capa_pre)}</p>
        <h2 class="retro-ano surgir" style="--a:1">${r.ano}</h2>
        <p class="retro-grande surgir" style="--a:2">${esc(tt.retro_capa_titulo)}</p>
        <p class="retro-sub surgir" style="--a:3">${esc(tt.retro_capa_sub)}</p>
        <p class="retro-dica-nav surgir" style="--a:5">${esc(tt.retro_como_andar)}</p>
      </div>`,
  });

  // 2. Quantos filmes, e o ritmo do ano ao lado do ano anterior.
  const dif = r.total - r.anterior;
  const comparar = !r.anterior ? tt.retro_sem_anterior(r.ano - 1)
    : dif > 0 ? tt.retro_mais(tt.filmes(dif), r.ano - 1)
      : dif < 0 ? tt.retro_menos(tt.filmes(-dif), r.ano - 1) : tt.retro_igual(r.ano - 1);
  const ritmo = graficoRitmo(r, area);
  lista.push({
    tom: 'azul',
    html: `<p class="retro-pre surgir">${esc(tt.retro_total_pre(r.ano))}</p>
      <h2 class="retro-numero surgir" style="--a:1"><span data-contar="${r.total}">${tt.numero(r.total)}</span> <small>${esc(tt.filme_palavra(r.total))}</small></h2>
      <p class="retro-sub surgir" style="--a:2">${esc(comparar)}</p>
      <div class="grafico surgir" style="--a:3"><h3>${esc(tt.retro_ritmo)}</h3>${ritmo.html}</div>${nota}`,
    ligar: ritmo.ligar,
  });

  // 3. As horas, e o ano dia a dia.
  const cal = graficoCalendario(r, area);
  const cheio = r.diaMaisCheio;
  const factos = [
    cheio && cheio.filmes.length > 1 && tt.retro_dia_cheio(dataCurta(r.ano, cheio.dia), tt.filmes(cheio.filmes.length)),
    r.sequencia.dias > 1 && tt.retro_sequencia(tt.numero(r.sequencia.dias)),
    tt.retro_dias_com(tt.numero(r.diasComFilmes)),
  ].filter(Boolean);
  lista.push({
    tom: 'verde',
    html: `<p class="retro-pre surgir">${esc(tt.retro_horas_pre)}</p>
      <h2 class="retro-numero surgir" style="--a:1"><span data-contar="${horas}">${tt.numero(horas)}</span> <small>${esc(tt.retro_horas_palavra(horas))}</small></h2>
      <p class="retro-sub surgir" style="--a:2">${esc(horas >= 48 ? tt.t_dias_seguidos(tt.numero(Math.round(horas / 24))) : tt.retro_horas_nota)}</p>
      <div class="grafico surgir" style="--a:3"><h3>${esc(tt.retro_calendario)}</h3>${cal.html}</div>
      <ul class="retro-factos surgir" style="--a:4">${factos.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`,
    ligar: cal.ligar,
  });

  // 4. Quando: o relógio do dia da semana e da hora.
  if (r.horaFavorita !== null) {
    const rel = graficoRelogio(r, area);
    lista.push({
      tom: 'noite',
      html: `<p class="retro-pre surgir">${esc(tt.retro_quando_pre)}</p>
        <h2 class="retro-titulo surgir" style="--a:1">${esc(tt.retro_quando(tt.noDia(r.diaFavorito), tt.periodo(r.horaFavorita)))}</h2>
        <div class="grafico surgir" style="--a:2"><h3>${esc(tt.retro_relogio)}</h3>${rel.html}</div>`,
      ligar: rel.ligar,
    });
  }

  // 5. Os géneros, mês a mês.
  if (r.generos.length) {
    const g = r.generos[0];
    const rio = r.generosPorMes.length > 1 ? graficoRio(r, area) : null;
    lista.push({
      tom: 'laranja',
      html: `<p class="retro-pre surgir">${esc(tt.retro_generos_pre)}</p>
        <h2 class="retro-titulo surgir" style="--a:1">${esc(tt.retro_genero(tt.genero(g.nome)))}</h2>
        <p class="retro-sub surgir" style="--a:2">${esc(tt.retro_genero_nota(tt.filmes(g.filmes.length), tt.numero(Math.round((g.filmes.length / r.total) * 100))))}</p>
        ${rio ? `<div class="grafico surgir" style="--a:3"><h3>${esc(tt.retro_rio)}</h3>${rio.html}</div>` : ''}`,
      ligar: rio?.ligar,
    });
  }

  // 6. Realizadores e atores.
  if (r.realizadores.length) {
    const topo = r.realizadores[0];
    const bolhas = graficoBolhas(r, area);
    const varios = topo.filmes.length < 2 && r.realizadores.length > 1;
    lista.push({
      tom: 'magenta',
      html: `<p class="retro-pre surgir">${esc(tt.retro_pessoas_pre)}</p>
        <h2 class="retro-titulo surgir" style="--a:1">${esc(varios ? tt.retro_realizadores_varios(tt.numero(r.realizadores.length)) : tt.retro_realizador(topo.nome))}</h2>
        ${varios ? '' : `<p class="retro-sub surgir" style="--a:2">${esc(tt.filmes(topo.filmes.length))}</p>`}
        <div class="grafico surgir" style="--a:3"><h3>${esc(tt.retro_bolhas)}</h3>${bolhas.html}</div>
        ${r.atores.length ? `<div class="retro-chips surgir" style="--a:4"><span class="retro-chips-rotulo">${esc(tt.retro_atores)}</span>${r.atores.slice(0, 5)
          .map((a) => `<span class="retro-chip">${esc(a.nome)} <b>${tt.numero(a.filmes.length)}</b></span>`).join('')}</div>` : ''}`,
      ligar: bolhas.ligar,
    });
  }

  // 7. Viagem no tempo: quando estrearam.
  if (r.comAno.length > 1) {
    const enxame = graficoEnxame(r, area);
    lista.push({
      tom: 'azul',
      html: `<p class="retro-pre surgir">${esc(tt.retro_tempo_pre)}</p>
        <h2 class="retro-titulo surgir" style="--a:1">${esc(tt.retro_mais_antigo(r.maisAntigo.ano))}</h2>
        <p class="retro-sub surgir" style="--a:2">${esc(tt.retro_idade(tt.numero(r.idadeMedia)))}</p>
        <div class="grafico surgir" style="--a:3"><h3>${esc(tt.retro_enxame)}</h3>${enxame.html}</div>`,
      ligar: enxame.ligar,
    });
  }

  // 8. As notas e as durações.
  const comAmbas = r.filmes.filter((f) => f.nota && f.minutos);
  if (comAmbas.length > 2) {
    const pontos = graficoPontos(r, comAmbas, area);
    lista.push({
      tom: 'verde',
      html: `<p class="retro-pre surgir">${esc(tt.retro_notas_pre)}</p>
        <h2 class="retro-titulo surgir" style="--a:1">${esc(tt.retro_nota_media(tt.decimal(r.notaMedia)))}</h2>
        <p class="retro-sub surgir" style="--a:2">${esc(tt.retro_notas_nota(r.melhor.nome, tt.decimal(r.melhor.nota)))}</p>
        <div class="grafico surgir" style="--a:3"><h3>${esc(tt.retro_pontos)}</h3>${pontos.html}</div>`,
      ligar: pontos.ligar,
    });
  }

  // 9. O perfil de quem vê.
  const radar = graficoRadar(r, area);
  lista.push({
    tom: 'violeta',
    html: `<p class="retro-pre surgir">${esc(tt.retro_perfil_pre)}</p>
      <h2 class="retro-perfil surgir" style="--a:1">${esc(tt[`retro_p_${r.perfil}`])}</h2>
      <p class="retro-sub surgir" style="--a:2">${esc(tt[`retro_p_${r.perfil}_nota`])}</p>
      <div class="grafico surgir" style="--a:3"><h3>${esc(tt.retro_radar)}</h3>${radar.html}</div>`,
    ligar: radar.ligar,
  });

  // 10. O filme do ano e os seguintes.
  if (r.filmeDoAno) {
    const f = r.filmeDoAno;
    const porque = f.vezes > 1 ? tt.visto_vezes(tt.vezes(f.vezes)) : f.nota ? tt.no_imdb(tt.decimal(f.nota)) : '';
    const resto = r.top.filter((x) => x !== f).slice(0, 4);
    lista.push({
      tom: 'magenta',
      html: `<p class="retro-pre surgir">${esc(tt.retro_top_pre)}</p>
        <div class="retro-top">
          <a class="retro-top-1 surgir nao-avancar" style="--a:1" href="${esc(ctx.link(f))}" title="${esc(ctx.tituloAbrir(f))}">${capaGrande(f)}
            <span class="retro-top-nome">${esc(f.nome)}</span>${porque ? `<span class="retro-top-porque">${esc(porque)}</span>` : ''}</a>
          ${resto.length ? `<ol class="retro-top-resto">${resto.map((x, i) => `<li class="surgir" style="--a:${2 + i}">
            <a class="nao-avancar" href="${esc(ctx.link(x))}" title="${esc(ctx.tituloAbrir(x))}"><b>${i + 2}</b>${capaPequena(x)}<span>${esc(x.nome)}</span></a></li>`).join('')}</ol>` : ''}
        </div>`,
    });
  }

  // 11. O resumo, para guardar como imagem.
  lista.push({ tom: 'violeta', html: resumoHtml(r, horas) });
  return lista;
}

// O nome fica por baixo da capa: só se vê se a imagem não carregar.
const capaGrande = (f) => `<span class="retro-capa-filme"><span>${esc(f.nome)}</span>${poster(f) ? `<img src="${esc(poster(f))}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
const capaPequena = (f) => `<span class="retro-capa-mini">${poster(f) ? `<img src="${esc(poster(f))}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;

function dataCurta(ano, dia) {
  const d = new Date(Date.UTC(ano, 0, 1) + dia * DIA);
  try { return d.toLocaleDateString(t().local, { day: 'numeric', month: 'long', timeZone: 'UTC' }); } catch { return d.toISOString().slice(0, 10); }
}

function resumoLinhas(r, horas) {
  const tt = t();
  return [
    [tt.col_filmes, tt.numero(r.total)],
    [tt.t_horas, tt.numero(horas)],
    r.generos[0] && [tt.t_genero, tt.genero(r.generos[0].nome)],
    r.realizadores[0] && [tt.t_realizador, r.realizadores[0].nome],
    [tt.retro_perfil_pre, tt[`retro_p_${r.perfil}`]],
    r.diaFavorito !== null && [tt.retro_dia_favorito, tt.dias[r.diaFavorito]],
  ].filter(Boolean);
}

function resumoHtml(r, horas) {
  const tt = t();
  const f = r.filmeDoAno;
  return `<div class="retro-resumo surgir">
      <div class="retro-resumo-topo"><span class="retro-resumo-marca">Pirate Stats</span><span class="retro-resumo-ano">${r.ano}</span></div>
      <div class="retro-resumo-corpo">
        ${f ? `<div class="retro-resumo-filme">${capaGrande(f)}<span class="retro-resumo-rotulo">${esc(tt.retro_top_pre)}</span><strong>${esc(f.nome)}</strong></div>` : ''}
        <dl class="retro-resumo-numeros">${resumoLinhas(r, horas).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      </div>
      ${r.top.length ? `<ol class="retro-resumo-top">${r.top.map((x) => `<li>${esc(x.nome)}</li>`).join('')}</ol>` : ''}
    </div>
    <div class="retro-acoes surgir" style="--a:2">
      <button class="botao" type="button" data-acao="descarregar">${esc(tt.retro_descarregar)}</button>
      <button class="botao fantasma" type="button" data-acao="de-novo">${esc(tt.retro_de_novo)}</button>
    </div>`;
}

// ——— Gráfico: o ritmo do ano (acumulado), ao lado do ano anterior ———

function graficoRitmo(r, { w, h }) {
  const tt = t();
  const m = { l: 34, r: 74, t: 14, b: 26 };
  const n = r.diasNoAno;
  // Num ano que ainda não acabou, a linha para no dia de hoje.
  const hoje = new Date();
  const fim = hoje.getFullYear() === r.ano
    ? Math.min(n - 1, Math.floor((Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()) - Date.UTC(r.ano, 0, 1)) / DIA)) : n - 1;
  const ant = r.acumuladoAnterior;
  const { passo, topo } = escala(Math.max(r.acumulado[fim], ant[ant.length - 1] || 0, 1));
  const x = (d) => m.l + (d / (n - 1)) * (w - m.l - m.r);
  const y = (v) => m.t + (1 - v / topo) * (h - m.t - m.b);
  const linha = (serie, ate) => serie.slice(0, ate + 1).map((v, d) => `${d ? 'L' : 'M'}${arred(x(d))},${arred(y(v))}`).join('');
  const deste = linha(r.acumulado, fim);
  const doAnterior = r.anterior ? linha(ant.slice(0, n), Math.min(n, ant.length) - 1) : '';
  const area = `${deste}L${arred(x(fim))},${arred(y(0))}L${arred(x(0))},${arred(y(0))}Z`;
  const inicioMes = Array.from({ length: 12 }, (_, i) => (Date.UTC(r.ano, i, 1) - Date.UTC(r.ano, 0, 1)) / DIA);
  const yFim = y(r.acumulado[fim]);
  let yFimAnt = y(ant[Math.min(n, ant.length) - 1] || 0);
  if (r.anterior && Math.abs(yFim - yFimAnt) < 16) yFimAnt = yFim + (yFimAnt >= yFim ? 16 : -16);
  const marcas = [];
  for (let v = 0; v <= topo; v += passo) marcas.push(v);
  const html = `${svgAbrir(w, h, tt.retro_ritmo, 'data-ritmo')}
    <defs><linearGradient id="retro-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${DESTAQUE}" stop-opacity="0.35"/><stop offset="1" stop-color="${DESTAQUE}" stop-opacity="0"/></linearGradient></defs>
    ${marcas.map((v) => `<line x1="${m.l}" x2="${arred(w - m.r)}" y1="${arred(y(v))}" y2="${arred(y(v))}" stroke="${v ? GRELHA : 'rgba(255,255,255,0.25)'}"/>
      <text x="${m.l - 8}" y="${arred(y(v) + 4)}" text-anchor="end" class="eixo">${tt.numero(v)}</text>`).join('')}
    ${inicioMes.map((d, i) => (i % (w < 500 ? 3 : 1) === 0 ? `<text x="${arred(x(d))}" y="${h - 6}" class="eixo">${esc(tt.mesesCurtos[i])}</text>` : '')).join('')}
    ${doAnterior ? `<path d="${doAnterior}" fill="none" stroke="${CINZA}" stroke-width="2" class="desenhar" pathLength="1"/>
      <circle cx="${arred(x(Math.min(n, ant.length) - 1))}" cy="${arred(y(ant[Math.min(n, ant.length) - 1]))}" r="4" fill="${CINZA}"/>
      <text x="${arred(w - m.r + 10)}" y="${arred(yFimAnt + 4)}" class="rotulo-fim mudo">${r.ano - 1}: ${tt.numero(r.anterior)}</text>` : ''}
    <path d="${area}" fill="url(#retro-area)" class="revelar"/>
    <path d="${deste}" fill="none" stroke="${DESTAQUE}" stroke-width="2.5" stroke-linejoin="round" class="desenhar" pathLength="1"/>
    <circle cx="${arred(x(fim))}" cy="${arred(yFim)}" r="5" fill="${DESTAQUE}" stroke="${FUNDO}" stroke-width="2" class="surgir" style="--a:6"/>
    <text x="${arred(Math.min(x(fim) + 10, w - m.r + 10))}" y="${arred(yFim + 4)}" class="rotulo-fim">${r.ano}: ${tt.numero(r.acumulado[fim])}</text>
    <line class="mira" x1="0" x2="0" y1="${m.t}" y2="${h - m.b}" stroke="rgba(255,255,255,0.4)" visibility="hidden"/>
    <rect x="${m.l}" y="${m.t}" width="${arred(w - m.l - m.r)}" height="${arred(h - m.t - m.b)}" fill="transparent" class="alvo"/>
  </svg>
  <div class="legenda"><span><i style="background:${DESTAQUE}"></i>${r.ano}</span>${r.anterior ? `<span><i style="background:${CINZA}"></i>${r.ano - 1}</span>` : ''}</div>
  ${tabela([tt.col_mes, String(r.ano), String(r.ano - 1)], inicioMes.map((d, i) => {
    const ultimo = i < 11 ? inicioMes[i + 1] - 1 : n - 1;
    return [tt.meses[i], ultimo <= fim ? tt.numero(r.acumulado[ultimo]) : '—', tt.numero(ant[Math.min(ultimo, ant.length - 1)] || 0)];
  }))}`;
  const ligar = (secao) => {
    const svg = secao.querySelector('[data-ritmo]');
    const mira = svg.querySelector('.mira');
    const alvo = svg.querySelector('.alvo');
    alvo.addEventListener('pointermove', (e) => {
      const p = pontoSvg(svg, e);
      const d = Math.max(0, Math.min(n - 1, Math.round(((p.x - m.l) / (w - m.l - m.r)) * (n - 1))));
      mira.setAttribute('x1', x(d));
      mira.setAttribute('x2', x(d));
      mira.setAttribute('visibility', 'visible');
      const linhas = [d <= fim && `${r.ano}: ${tt.filmes(r.acumulado[d])}`, r.anterior && `${r.ano - 1}: ${tt.filmes(ant[Math.min(d, ant.length - 1)])}`].filter(Boolean);
      const caixa = svg.getBoundingClientRect();
      mostrarDica(`<strong>${esc(dataCurta(r.ano, d))}</strong>${linhas.map((l) => `<br>${esc(l)}`).join('')}`,
        caixa.left + (x(d) / w) * caixa.width, caixa.top + (m.t / h) * caixa.height);
    });
    alvo.addEventListener('pointerleave', () => { mira.setAttribute('visibility', 'hidden'); esconderDica(); });
  };
  return { html, ligar };
}

// ——— Gráfico: o calendário do ano (um quadrado por dia) ———

function graficoCalendario(r, { w }) {
  const tt = t();
  const colunas = Math.ceil((r.diasNoAno + r.primeiroDia) / 7);
  const esquerda = 30;
  // Num ecrã estreito, o ano parte-se em duas metades, uma por baixo da outra.
  let partes = 1;
  let passo = Math.min(17, Math.floor((w - esquerda) / colunas));
  if (passo < 10) { partes = 2; passo = Math.min(17, Math.floor((w - esquerda) / Math.ceil(colunas / 2))); }
  const lado = passo - 3;
  const porParte = Math.ceil(colunas / partes);
  const alturaParte = 18 + 7 * passo + 10;
  const altura = partes * alturaParte;
  const max = Math.max(1, ...r.porDia.map((l) => l.length));
  const cor = (n) => (n === 0 ? CALOR[0] : CALOR[Math.min(4, max <= 4 ? n : Math.ceil((n / max) * 4))]);
  const pos = (d) => {
    const i = d + r.primeiroDia;
    const col = Math.floor(i / 7);
    const parte = Math.floor(col / porParte);
    return { x: esquerda + (col - parte * porParte) * passo, y: parte * alturaParte + 18 + (i % 7) * passo, parte };
  };
  let celulas = '';
  for (let d = 0; d < r.diasNoAno; d++) {
    const { x, y } = pos(d);
    const n = r.porDia[d].length;
    celulas += `<rect x="${x}" y="${y}" width="${lado}" height="${lado}" rx="2.5" fill="${cor(n)}" data-d="${d}" class="${n ? 'cheio' : ''}" style="--c:${Math.floor((d + r.primeiroDia) / 7)}"/>`;
  }
  let meses = '';
  for (let m = 0; m < 12; m++) {
    const d = (Date.UTC(r.ano, m, 1) - Date.UTC(r.ano, 0, 1)) / DIA;
    const { x, parte } = pos(d + ((7 - ((d + r.primeiroDia) % 7)) % 7)); // a primeira coluna inteira do mês
    meses += `<text x="${x}" y="${parte * alturaParte + 11}" class="eixo">${esc(tt.mesesCurtos[m])}</text>`;
  }
  let dias = '';
  for (let p = 0; p < partes; p++) {
    for (const s of [0, 2, 4]) dias += `<text x="${esquerda - 6}" y="${p * alturaParte + 18 + s * passo + lado - 1}" text-anchor="end" class="eixo">${esc(tt.diasCurtos[s])}</text>`;
  }
  const largura = esquerda + porParte * passo;
  const html = `<div class="retro-calendario">${svgAbrir(largura, altura, tt.retro_calendario, 'data-calendario')}${meses}${dias}<g class="celulas">${celulas}</g></svg></div>
    <div class="legenda escala"><span>${esc(tt.retro_escala_menos)}</span>${CALOR.map((c) => `<i style="background:${c}"></i>`).join('')}<span>${esc(tt.retro_escala_mais)}</span></div>
    ${tabela([tt.col_mes, tt.col_filmes, tt.retro_col_dias], r.porMes.map((l, i) => {
      const inicio = (mes) => (Date.UTC(r.ano, mes, 1) - Date.UTC(r.ano, 0, 1)) / DIA;
      const dias = r.porDia.slice(inicio(i), i < 11 ? inicio(i + 1) : r.diasNoAno).filter((x) => x.length).length;
      return [tt.meses[i], tt.numero(l.length), tt.numero(dias)];
    }))}`;
  const ligar = (secao) => ligarMarcas(secao.querySelector('[data-calendario]'), 'rect[data-d]', (el) => {
    const filmes = r.porDia[Number(el.dataset.d)];
    return `<strong>${esc(dataCurta(r.ano, Number(el.dataset.d)))}</strong><br>${esc(filmes.length ? tt.filmes(filmes.length) : tt.retro_sem_filmes)}${listaFilmes(filmes)}`;
  });
  return { html, ligar };
}

// ——— Gráfico: o relógio (anéis = dias da semana, fatias = horas) ———

function graficoRelogio(r, { w, h }) {
  const tt = t();
  const lado = Math.min(w, h + 120, 500);
  const c = lado / 2;
  const fora = c - 28;
  const dentro = fora * 0.3;
  const anel = (fora - dentro) / 7;
  const max = Math.max(1, ...r.grelha.flat());
  const cor = (n) => (n === 0 ? CALOR[0] : CALOR[Math.min(4, max <= 4 ? n : Math.ceil((n / max) * 4))]);
  const ponto = (raio, ang) => [c + raio * Math.cos(ang), c + raio * Math.sin(ang)];
  const fatia = (r0, r1, a0, a1) => {
    const [x0, y0] = ponto(r1, a0); const [x1, y1] = ponto(r1, a1);
    const [x2, y2] = ponto(r0, a1); const [x3, y3] = ponto(r0, a0);
    return `M${arred(x0)},${arred(y0)}A${arred(r1)},${arred(r1)} 0 0 1 ${arred(x1)},${arred(y1)}L${arred(x2)},${arred(y2)}A${arred(r0)},${arred(r0)} 0 0 0 ${arred(x3)},${arred(y3)}Z`;
  };
  const ang = (hora) => -Math.PI / 2 + (hora / 24) * Math.PI * 2;
  let celulas = '';
  for (let s = 0; s < 7; s++) {
    for (let hora = 0; hora < 24; hora++) {
      const n = r.grelha[s][hora];
      celulas += `<path d="${fatia(dentro + s * anel + 1, dentro + (s + 1) * anel - 1, ang(hora) + 0.012, ang(hora + 1) - 0.012)}" fill="${cor(n)}"
        data-s="${s}" data-h="${hora}" class="${n ? 'cheio' : ''}" style="--c:${hora}"/>`;
    }
  }
  const horas = [0, 3, 6, 9, 12, 15, 18, 21].map((hora) => {
    const [x, y] = ponto(fora + 14, ang(hora));
    return `<text x="${arred(x)}" y="${arred(y + 4)}" text-anchor="middle" class="eixo">${esc(tt.hora(hora))}</text>`;
  }).join('');
  const diasRotulos = [0, 6].map((s) => {
    const [x, y] = ponto(dentro + (s + 0.5) * anel, ang(0) - 0.07);
    return `<text x="${arred(x)}" y="${arred(y + 4)}" text-anchor="end" class="eixo pequeno">${esc(tt.diasCurtos[s])}</text>`;
  }).join('');
  const hf = r.horaFavorita;
  const html = `<div class="retro-relogio">${svgAbrir(lado, lado, tt.retro_relogio, 'data-relogio')}
      <g class="celulas">${celulas}</g>${horas}${diasRotulos}
      <text x="${c}" y="${c - 4}" text-anchor="middle" class="relogio-hora">${esc(tt.hora(hf))}</text>
      <text x="${c}" y="${c + 16}" text-anchor="middle" class="eixo">${esc(tt.retro_a_tua_hora)}</text>
    </svg>
    <div class="retro-relogio-nota"><p>${esc(tt.retro_relogio_nota(tt.diasCurtos[0], tt.diasCurtos[6]))}</p>
      <div class="legenda escala"><span>${esc(tt.retro_escala_menos)}</span>${CALOR.map((k) => `<i style="background:${k}"></i>`).join('')}<span>${esc(tt.retro_escala_mais)}</span></div></div></div>
    ${tabela([tt.col_dia, tt.col_filmes, tt.retro_col_hora_mais], tt.dias.map((d, s) => {
      const linha = r.grelha[s];
      const total = linha.reduce((a, b) => a + b, 0);
      const melhor = linha.indexOf(Math.max(...linha));
      return [d, tt.numero(total), total ? tt.das_as(melhor, (melhor + 1) % 24) : '—'];
    }))}`;
  const ligar = (secao) => ligarMarcas(secao.querySelector('[data-relogio]'), 'path[data-s]', (el) => {
    const s = Number(el.dataset.s);
    const hora = Number(el.dataset.h);
    const filmes = r.porSemana[s].filter((f) => r.porHora[hora].includes(f));
    return `<strong>${esc(`${tt.dias[s]}, ${tt.das_as(hora, (hora + 1) % 24)}`)}</strong><br>${esc(filmes.length ? tt.filmes(filmes.length) : tt.retro_sem_filmes)}${listaFilmes(filmes)}`;
  });
  return { html, ligar };
}

// ——— Gráfico: os géneros mês a mês (camadas à volta de um eixo central) ———

// Curva que passa pelos pontos sem os ultrapassar (Fritsch–Carlson): duas
// camadas vizinhas partilham a mesma fronteira, por isso nunca se cruzam.
function curvaMonotona(pts) {
  const n = pts.length;
  const dx = [];
  const inc = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; inc[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
  const tg = Array(n).fill(0);
  tg[0] = inc[0];
  tg[n - 1] = inc[n - 2];
  for (let i = 1; i < n - 1; i++) tg[i] = inc[i - 1] * inc[i] <= 0 ? 0 : (inc[i - 1] + inc[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (inc[i] === 0) { tg[i] = 0; tg[i + 1] = 0; continue; }
    const a = tg[i] / inc[i];
    const b = tg[i + 1] / inc[i];
    const s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); tg[i] = k * a * inc[i]; tg[i + 1] = k * b * inc[i]; }
  }
  const seg = [];
  for (let i = 0; i < n - 1; i++) {
    const d = dx[i] / 3;
    seg.push([pts[i], [pts[i][0] + d, pts[i][1] + tg[i] * d], [pts[i + 1][0] - d, pts[i + 1][1] - tg[i + 1] * d], pts[i + 1]]);
  }
  return seg;
}
const p2 = ([x, y]) => `${arred(x)},${arred(y)}`;

function graficoRio(r, { w, h }) {
  const tt = t();
  const camadas = r.generosPorMes;
  const m = { l: 10, r: 10, t: 10, b: 26 };
  const totais = Array.from({ length: 12 }, (_, i) => camadas.reduce((s, c) => s + c.meses[i], 0));
  const max = Math.max(1, ...totais);
  const esc2 = ((h - m.t - m.b) / max) * 0.96;
  const cy = m.t + (h - m.t - m.b) / 2;
  const x = (i) => m.l + (i / 11) * (w - m.l - m.r);
  // Fronteiras: da de baixo (metade do total abaixo do centro) para cima.
  const fronteiras = [];
  for (let k = 0; k <= camadas.length; k++) {
    fronteiras.push(curvaMonotona(Array.from({ length: 12 }, (_, i) => {
      const base = -totais[i] / 2 + camadas.slice(0, k).reduce((s, c) => s + c.meses[i], 0);
      return [x(i), cy - base * esc2];
    })));
  }
  const caminho = (baixo, cima) => `M${p2(baixo[0][0])}${baixo.map((s) => `C${p2(s[1])} ${p2(s[2])} ${p2(s[3])}`).join('')}`
    + `L${p2(cima[cima.length - 1][3])}${[...cima].reverse().map((s) => `C${p2(s[2])} ${p2(s[1])} ${p2(s[0])}`).join('')}Z`;
  const rotulos = camadas.map((c, k) => {
    let melhor = 0;
    c.meses.forEach((v, i) => { if (v > c.meses[melhor]) melhor = i; });
    const grossura = c.meses[melhor] * esc2;
    if (grossura < 20) return '';
    const base = -totais[melhor] / 2 + camadas.slice(0, k).reduce((s, cc) => s + cc.meses[melhor], 0) + c.meses[melhor] / 2;
    const ancora = melhor === 0 ? 'start' : melhor === 11 ? 'end' : 'middle';
    const dxr = melhor === 0 ? 6 : melhor === 11 ? -6 : 0;
    return `<text x="${arred(x(melhor) + dxr)}" y="${arred(cy - base * esc2 + 4)}" text-anchor="${ancora}" class="rotulo-dentro">${esc(tt.genero(c.nome))}</text>`;
  }).join('');
  const html = `${svgAbrir(w, h, tt.retro_rio, 'data-rio')}
      <g class="camadas">${camadas.map((c, k) => `<path d="${caminho(fronteiras[k], fronteiras[k + 1])}" fill="${CORES[k]}" stroke="${FUNDO}" stroke-width="2" style="--a:${k}"/>`).join('')}</g>
      ${rotulos}
      ${tt.mesesCurtos.map((mes, i) => (w < 500 && i % 2 ? '' : `<text x="${arred(x(i))}" y="${h - 6}" text-anchor="middle" class="eixo">${esc(mes)}</text>`)).join('')}
      <line class="mira" x1="0" x2="0" y1="${m.t}" y2="${h - m.b}" stroke="rgba(255,255,255,0.5)" visibility="hidden"/>
      <rect x="0" y="0" width="${w}" height="${h - m.b}" fill="transparent" class="alvo"/>
    </svg>
    <div class="legenda">${camadas.map((c, k) => `<span><i style="background:${CORES[k]}"></i>${esc(tt.genero(c.nome))}</span>`).join('')}</div>
    ${tabela([tt.col_mes, ...camadas.map((c) => tt.genero(c.nome))], tt.meses.map((mes, i) => [mes, ...camadas.map((c) => tt.numero(c.meses[i]))]))}`;
  const ligar = (secao) => {
    const svg = secao.querySelector('[data-rio]');
    const mira = svg.querySelector('.mira');
    const alvo = svg.querySelector('.alvo');
    alvo.addEventListener('pointermove', (e) => {
      const p = pontoSvg(svg, e);
      const i = Math.max(0, Math.min(11, Math.round(((p.x - m.l) / (w - m.l - m.r)) * 11)));
      mira.setAttribute('x1', x(i));
      mira.setAttribute('x2', x(i));
      mira.setAttribute('visibility', 'visible');
      const caixa = svg.getBoundingClientRect();
      mostrarDica(`<strong>${esc(tt.meses[i])}</strong>${[...camadas].map((c, k) => ({ c, k })).sort((a, b) => b.c.meses[i] - a.c.meses[i])
        .map(({ c, k }) => `<br><i class="ponto" style="background:${CORES[k]}"></i>${esc(tt.genero(c.nome))}: ${tt.numero(c.meses[i])}`).join('')}`,
      caixa.left + (x(i) / w) * caixa.width, caixa.top + 10);
    });
    alvo.addEventListener('pointerleave', () => { mira.setAttribute('visibility', 'hidden'); esconderDica(); });
  };
  return { html, ligar };
}

// ——— Gráfico: as bolhas dos realizadores (área = filmes) ———

function graficoBolhas(r, { w, h }) {
  const tt = t();
  const lista = r.realizadores.slice(0, w < 500 ? 10 : 16);
  const max = lista[0].filmes.length;
  const base = 30;
  // A área conta os filmes (raio pela raiz), com o maior a 2,4× o raio do mais pequeno.
  const maior = Math.sqrt(max);
  const bolhas = lista.map((d) => ({ d, r: base * (1 + 1.4 * (maior > 1 ? (Math.sqrt(d.filmes.length) - 1) / (maior - 1) : 0)) }));
  // Em espiral (achatada, para ocupar a largura): cada bolha no primeiro sítio livre.
  const colocadas = [];
  const proporcao = Math.max(1, w / h);
  for (const b of bolhas) {
    for (let a = 0, raio = 0; ; a += 0.3, raio += 0.5) {
      const x = raio * Math.cos(a) * proporcao;
      const y = raio * Math.sin(a);
      if (colocadas.every((o) => Math.hypot(o.x - x, o.y - y) >= o.r + b.r + 4)) { Object.assign(b, { x, y }); break; }
    }
    colocadas.push(b);
  }
  const x0 = Math.min(...colocadas.map((b) => b.x - b.r));
  const x1 = Math.max(...colocadas.map((b) => b.x + b.r));
  const y0 = Math.min(...colocadas.map((b) => b.y - b.r));
  const y1 = Math.max(...colocadas.map((b) => b.y + b.r));
  const s = Math.min((w - 8) / (x1 - x0), (h - 8) / (y1 - y0), 1.6);
  const ox = (w - (x1 - x0) * s) / 2 - x0 * s;
  const oy = (h - (y1 - y0) * s) / 2 - y0 * s;
  const altura = Math.min(h, (y1 - y0) * s + 8);
  const ajusteY = (altura - h) / 2;
  const circulos = colocadas.map((b, i) => {
    const cx = ox + b.x * s;
    const cy = oy + b.y * s + ajusteY;
    const raio = b.r * s;
    const letras = Math.floor((raio * 2 - 10) / 7.5);
    const nome = b.d.nome.length > letras ? `${b.d.nome.slice(0, Math.max(1, letras - 1))}…` : b.d.nome;
    const rotulo = raio >= 26 && letras >= 4
      ? `<text x="${arred(cx)}" y="${arred(cy + (raio >= 36 ? -2 : 4))}" text-anchor="middle" class="rotulo-bolha">${esc(nome)}</text>
         ${raio >= 36 ? `<text x="${arred(cx)}" y="${arred(cy + 15)}" text-anchor="middle" class="rotulo-bolha numero">${tt.numero(b.d.filmes.length)}</text>` : ''}` : '';
    return `<g class="bolha" data-i="${i}" style="--a:${i}"><circle cx="${arred(cx)}" cy="${arred(cy)}" r="${arred(raio)}" fill="${i === 0 && max > 1 ? DESTAQUE : APAGADO}"/>${rotulo}</g>`;
  }).join('');
  const html = `${svgAbrir(w, altura, tt.retro_bolhas, 'data-bolhas')}${circulos}</svg>
    ${tabela([tt.col_realizador, tt.col_filmes], r.realizadores.slice(0, 30).map((d) => [d.nome, tt.numero(d.filmes.length)]))}`;
  const ligar = (secao) => ligarMarcas(secao.querySelector('[data-bolhas]'), 'g.bolha', (el) => {
    const d = colocadas[Number(el.dataset.i)].d;
    return `<strong>${esc(d.nome)}</strong><br>${esc(tt.filmes(d.filmes.length))}${listaFilmes(d.filmes)}`;
  });
  return { html, ligar };
}

// ——— Gráfico: quando estrearam (um ponto por filme, sem se sobreporem) ———

function graficoEnxame(r, { w }) {
  const tt = t();
  const n = r.comAno.length;
  const raio = (w < 500 ? 4.5 : 6) * (n < 40 ? 1.6 : n < 120 ? 1.25 : 1);
  const diam = raio * 2 + 2;
  const m = { l: 16, r: 16 };
  const de = Math.floor(r.maisAntigo.ano / 10) * 10;
  const ate = r.ano + 1;
  const x = (ano) => m.l + ((ano - de) / (ate - de)) * (w - m.l - m.r);
  const pontos = r.comAno.map((f) => ({ f, x: x(f.ano + 0.5), y: 0 })).sort((a, b) => a.x - b.x);
  const colocados = [];
  for (const p of pontos) {
    const perto = colocados.filter((q) => Math.abs(q.x - p.x) < diam);
    for (let k = 0; ; k++) {
      const y = (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 2;
      if (perto.every((q) => Math.hypot(q.x - p.x, q.y - y) >= diam)) { p.y = y; break; }
    }
    colocados.push(p);
  }
  const alto = Math.max(...pontos.map((p) => Math.abs(p.y))) + raio + 34;
  const h = alto * 2 + 24;
  const cy = alto;
  const decadas = [];
  for (let d = de; d <= r.ano; d += w < 500 && ate - de > 60 ? 20 : 10) decadas.push(d);
  const topo = cy - (alto - 34) - 6;
  const anotar = (p, texto) => {
    const ancora = p.x < w * 0.2 ? 'start' : p.x > w * 0.8 ? 'end' : 'middle';
    return `<line x1="${arred(p.x)}" x2="${arred(p.x)}" y1="${arred(topo)}" y2="${arred(cy + p.y - raio - 2)}" stroke="rgba(255,255,255,0.35)"/>
      <text x="${arred(p.x)}" y="${arred(topo - 6)}" text-anchor="${ancora}" class="rotulo-fim">${esc(texto)}</text>`;
  };
  const antigo = pontos[0];
  const novo = pontos[pontos.length - 1];
  const html = `${svgAbrir(w, h, tt.retro_enxame, 'data-enxame')}
      ${decadas.map((d) => `<line x1="${arred(x(d))}" x2="${arred(x(d))}" y1="10" y2="${h - 22}" stroke="${GRELHA}"/>
        <text x="${arred(x(d))}" y="${h - 6}" text-anchor="middle" class="eixo">${d}</text>`).join('')}
      ${pontos.map((p, i) => `<circle cx="${arred(p.x)}" cy="${arred(cy + p.y)}" r="${raio}" fill="${p === antigo || p === novo ? DESTAQUE : '#6f6a8f'}"
        stroke="${FUNDO}" stroke-width="1.5" data-i="${i}" style="--a:${Math.round((p.x / w) * 12)}"/>`).join('')}
      ${anotar(antigo, `${antigo.f.nome} (${antigo.f.ano})`)}
      ${novo !== antigo ? anotar(novo, `${novo.f.nome} (${novo.f.ano})`) : ''}
    </svg>
    ${tabela([tt.col_decada, tt.col_filmes], [...new Set(r.comAno.map((f) => Math.floor(f.ano / 10) * 10))].map((d) => [tt.decada(d), tt.numero(r.comAno.filter((f) => Math.floor(f.ano / 10) * 10 === d).length)]))}`;
  const ligar = (secao) => ligarMarcas(secao.querySelector('[data-enxame]'), 'circle[data-i]', (el) => {
    const f = pontos[Number(el.dataset.i)].f;
    return `<strong>${esc(f.nome)}</strong><br>${esc(tt.estreou(f.ano))}`;
  });
  return { html, ligar };
}

// ——— Gráfico: nota no IMDb × duração (um ponto por filme) ———

function graficoPontos(r, filmes, { w, h }) {
  const tt = t();
  const m = { l: 40, r: 16, t: 14, b: 40 };
  const minDur = Math.floor(Math.min(...filmes.map((f) => f.minutos)) / 30) * 30;
  const maxDur = Math.ceil(Math.max(...filmes.map((f) => f.minutos)) / 30) * 30 || minDur + 30;
  const notas = filmes.map((f) => f.nota);
  const minNota = Math.max(0, Math.floor(Math.min(...notas) - 0.4));
  const maxNota = Math.min(10, Math.ceil(Math.max(...notas) + 0.4));
  const passoNota = maxNota - minNota > 4 ? 1 : 0.5;
  const x = (v) => m.l + ((v - minDur) / Math.max(1, maxDur - minDur)) * (w - m.l - m.r);
  const y = (v) => m.t + (1 - (v - minNota) / (maxNota - minNota)) * (h - m.t - m.b);
  const pontos = filmes.map((f) => ({ f, x: x(f.minutos), y: y(f.nota) }));
  const passoDur = maxDur - minDur > 120 ? 60 : 30;
  const xs = [];
  for (let v = minDur; v <= maxDur; v += passoDur) xs.push(v);
  const ys = [];
  for (let v = minNota; v <= maxNota; v += passoNota) ys.push(v);
  const destaques = [[r.melhor, tt.retro_melhor], [r.pior, tt.retro_pior]].filter(([f]) => f && filmes.includes(f));
  const html = `${svgAbrir(w, h, tt.retro_pontos, 'data-pontos')}
      ${ys.map((v) => `<line x1="${m.l}" x2="${w - m.r}" y1="${arred(y(v))}" y2="${arred(y(v))}" stroke="${GRELHA}"/>
        <text x="${m.l - 8}" y="${arred(y(v) + 4)}" text-anchor="end" class="eixo">${Number.isInteger(v) ? v : tt.decimal(v)}</text>`).join('')}
      ${xs.map((v) => `<text x="${arred(x(v))}" y="${h - 22}" text-anchor="middle" class="eixo">${esc(duracaoCurta(v))}</text>`).join('')}
      <text x="${arred((m.l + w - m.r) / 2)}" y="${h - 4}" text-anchor="middle" class="eixo">${esc(tt.retro_eixo_duracao)}</text>
      <line x1="${m.l}" x2="${w - m.r}" y1="${arred(y(r.notaMedia))}" y2="${arred(y(r.notaMedia))}" stroke="${CINZA}"/>
      <text x="${w - m.r}" y="${arred(y(r.notaMedia) - 6)}" text-anchor="end" class="eixo">${esc(tt.retro_media(tt.decimal(r.notaMedia)))}</text>
      ${pontos.map((p, i) => `<circle cx="${arred(p.x)}" cy="${arred(p.y)}" r="6" fill="${destaques.some(([f]) => f === p.f) ? DESTAQUE : '#6f6a8f'}"
        stroke="${FUNDO}" stroke-width="2" data-i="${i}" style="--a:${i % 12}"/>`).join('')}
      ${destaques.map(([f, rotulo]) => {
        const p = pontos.find((q) => q.f === f);
        const texto = `${rotulo}: ${f.nome}`;
        const ancora = p.x < w * 0.25 ? 'start' : p.x > w * 0.75 ? 'end' : 'middle';
        // Por cima ou por baixo do ponto: onde tapar menos pontos (a largura é uma estimativa).
        const larg = texto.length * 7.2;
        const x0 = ancora === 'start' ? p.x : ancora === 'end' ? p.x - larg : p.x - larg / 2;
        const tapa = (ty) => pontos.filter((q) => q !== p && q.x > x0 - 6 && q.x < x0 + larg + 6 && q.y > ty - 19 && q.y < ty + 5).length;
        const opcoes = [p.y - 12, p.y + 22].filter((ty) => ty > m.t + 10 && ty < h - m.b - 4);
        const ty = opcoes.sort((a, b) => tapa(a) - tapa(b))[0] ?? p.y - 12;
        return `<text x="${arred(p.x)}" y="${arred(ty)}" text-anchor="${ancora}" class="rotulo-fim">${esc(texto)}</text>`;
      }).join('')}
      <circle class="anel" r="10" fill="none" stroke="${TINTA}" stroke-width="2" visibility="hidden"/>
      <rect x="${m.l}" y="${m.t}" width="${w - m.l - m.r}" height="${h - m.t - m.b}" fill="transparent" class="alvo"/>
    </svg>
    ${tabela([tt.retro_col_filme, tt.retro_eixo_duracao, tt.retro_col_nota], [...filmes].sort((a, b) => b.nota - a.nota).map((f) => [f.nome, duracaoCurta(f.minutos), tt.decimal(f.nota)]))}`;
  const ligar = (secao) => {
    const svg = secao.querySelector('[data-pontos]');
    const anel = svg.querySelector('.anel');
    const alvo = svg.querySelector('.alvo');
    // O ponto mais perto do rato (não é preciso acertar em cima de um ponto de 12 px).
    alvo.addEventListener('pointermove', (e) => {
      const q = pontoSvg(svg, e);
      let melhor = null;
      let dist = 36;
      for (const p of pontos) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < dist) { dist = d; melhor = p; } }
      if (!melhor) { anel.setAttribute('visibility', 'hidden'); esconderDica(); return; }
      anel.setAttribute('cx', melhor.x);
      anel.setAttribute('cy', melhor.y);
      anel.setAttribute('visibility', 'visible');
      const caixa = svg.getBoundingClientRect();
      mostrarDica(`<strong>${esc(melhor.f.nome)}</strong><br>${esc(`${duracaoCurta(melhor.f.minutos)} · ${tt.no_imdb(tt.decimal(melhor.f.nota))}`)}`,
        caixa.left + (melhor.x / w) * caixa.width, caixa.top + (melhor.y / h) * caixa.height - 8);
    });
    alvo.addEventListener('pointerleave', () => { anel.setAttribute('visibility', 'hidden'); esconderDica(); });
  };
  return { html, ligar };
}

const duracaoCurta = (min) => (min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}` : `${min} min`);

// ——— Gráfico: o radar do perfil (1 = o limite de cada perfil) ———

function graficoRadar(r, { w }) {
  const tt = t();
  const lado = Math.min(w, 540);
  const c = lado / 2;
  const R = Math.min(170, c - 100);
  const chaves = ['noite', 'fim_de_semana', 'maratona', 'classicos', 'estreias'];
  const topo = 1.5;
  const valores = chaves.map((k) => Math.min(topo, r.pontosPerfil[k] || 0) / topo);
  const ang = (i) => -Math.PI / 2 + (i / chaves.length) * Math.PI * 2;
  const pt = (i, v) => [c + R * v * Math.cos(ang(i)), c + R * v * Math.sin(ang(i))];
  const poli = (v) => chaves.map((_, i) => p2(pt(i, typeof v === 'number' ? v : v[i]))).join(' ');
  const ind = r.indicadores;
  const pct = (v) => `${tt.numero(Math.round(v * 100))} %`;
  const detalhe = [pct(ind.noite), pct(ind.fimDeSemana), tt.retro_num_dia(tt.filmes(ind.maxDia)), pct(ind.antigos), pct(ind.recentes)];
  const html = `<div class="retro-radar">${svgAbrir(lado, lado, tt.retro_radar, 'data-radar')}
      ${[1 / 3, 2 / 3, 1].map((v) => `<polygon points="${poli(v)}" fill="none" stroke="${v === 2 / 3 ? 'rgba(255,255,255,0.3)' : GRELHA}"/>`).join('')}
      ${chaves.map((_, i) => `<line x1="${c}" y1="${c}" x2="${arred(pt(i, 1)[0])}" y2="${arred(pt(i, 1)[1])}" stroke="${GRELHA}"/>`).join('')}
      <polygon points="${poli(valores)}" fill="${DESTAQUE}" fill-opacity="0.3" stroke="${DESTAQUE}" stroke-width="2" stroke-linejoin="round" class="crescer"/>
      ${valores.map((v, i) => `<circle cx="${arred(pt(i, v)[0])}" cy="${arred(pt(i, v)[1])}" r="5" fill="${DESTAQUE}" stroke="${FUNDO}" stroke-width="2" data-i="${i}" class="surgir" style="--a:${4 + i}"/>`).join('')}
      ${chaves.map((k, i) => {
        const [x, y] = pt(i, 1.17);
        const ancora = Math.abs(x - c) < 10 ? 'middle' : x < c ? 'end' : 'start';
        return `<text x="${arred(x)}" y="${arred(y)}" text-anchor="${ancora}" class="rotulo-fim${k === r.perfil ? ' forte' : ''}">${esc(tt.retro_eixos[i])}</text>
          <text x="${arred(x)}" y="${arred(y + 16)}" text-anchor="${ancora}" class="eixo">${esc(detalhe[i])}</text>`;
      }).join('')}
    </svg></div>
    <p class="retro-rodape">${esc(tt.retro_radar_nota)}</p>
    ${tabela([tt.retro_col_traco, tt.retro_col_valor], chaves.map((k, i) => [tt.retro_eixos[i], detalhe[i]]))}`;
  const ligar = (secao) => ligarMarcas(secao.querySelector('[data-radar]'), 'circle[data-i]', (el) => {
    const i = Number(el.dataset.i);
    return `<strong>${esc(tt.retro_eixos[i])}</strong><br>${esc(detalhe[i])}`;
  });
  return { html, ligar };
}

// ——— A imagem para guardar (desenhada num canvas, 1080 × 1350) ———

async function descarregarImagem() {
  const tt = t();
  const r = dados;
  const horas = Math.round(r.minutos / 60);
  const W = 1080;
  const H = 1350;
  const tela = document.createElement('canvas');
  tela.width = W;
  tela.height = H;
  const g = tela.getContext('2d');
  const letra = (peso, tamanho) => `${peso} ${tamanho}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const cortar = (texto, largura) => {
    let s = String(texto);
    if (g.measureText(s).width <= largura) return s;
    while (s.length > 1 && g.measureText(`${s}…`).width > largura) s = s.slice(0, -1);
    return `${s}…`;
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

  g.fillStyle = TINTA_2;
  g.font = letra(700, 34);
  g.fillText('Pirate Stats', 80, 110);
  g.font = letra(600, 28);
  g.textAlign = 'right';
  g.fillText('piratestats.stream', W - 80, 108);
  g.textAlign = 'left';
  g.fillStyle = TINTA;
  g.font = letra(800, 220);
  g.fillText(String(r.ano), 70, 320);
  g.font = letra(700, 46);
  g.fillText(cortar(tt.retro_capa_titulo, W - 160), 80, 390);

  // A capa do filme do ano: as do IMDb vêm do próprio site (/capa/…), porque o
  // servidor das capas não deixa usá-las num canvas; as outras, se deixarem.
  const f = r.filmeDoAno;
  const capaCanvas = f && (/^tt\d+$/.test(f.id) ? `/capa/${f.id}` : poster(f));
  let y0 = 470;
  if (capaCanvas) {
    const img = await new Promise((ok) => {
      const i = new Image();
      i.crossOrigin = 'anonymous';
      const desistir = setTimeout(() => ok(null), 4000);
      i.onload = () => { clearTimeout(desistir); ok(i); };
      i.onerror = () => { clearTimeout(desistir); ok(null); };
      i.src = capaCanvas;
    });
    if (img) {
      g.save();
      g.beginPath();
      g.roundRect(80, y0, 300, 450, 24);
      g.clip();
      g.drawImage(img, 80, y0, 300, 450);
      g.restore();
    } else {
      g.fillStyle = APAGADO;
      g.beginPath();
      g.roundRect(80, y0, 300, 450, 24);
      g.fill();
    }
  }
  const xTexto = f ? 430 : 80;
  const largura = W - xTexto - 80;
  if (f) {
    g.fillStyle = TINTA_2;
    g.font = letra(600, 30);
    g.fillText(cortar(tt.retro_top_pre, largura), xTexto, y0 + 40);
    g.fillStyle = TINTA;
    g.font = letra(800, 48);
    g.fillText(cortar(f.nome, largura), xTexto, y0 + 100);
  }
  g.font = letra(600, 32);
  r.top.filter((x) => x !== f).slice(0, 4).forEach((x, i) => {
    g.fillStyle = TINTA_2;
    g.fillText(String(i + 2), xTexto, y0 + 190 + i * 62);
    g.fillStyle = TINTA;
    g.fillText(cortar(x.nome, largura - 50), xTexto + 46, y0 + 190 + i * 62);
  });

  // Os números, em duas colunas.
  const linhas = resumoLinhas(r, horas);
  y0 = 1000;
  linhas.forEach(([k, v], i) => {
    const x = 80 + (i % 2) * 470;
    const y = y0 + Math.floor(i / 2) * 110;
    g.fillStyle = TINTA_2;
    g.font = letra(600, 28);
    g.fillText(cortar(k, 420), x, y);
    g.fillStyle = TINTA;
    g.font = letra(800, 44);
    g.fillText(cortar(v, 420), x, y + 50);
  });

  tela.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pirate-stats-${r.ano}.png`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');
}
