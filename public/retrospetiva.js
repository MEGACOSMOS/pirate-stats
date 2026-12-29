// A retrospetiva do ano: uma sequência de ecrãs, como uma história. Cada ecrã diz uma só coisa,
// ao centro, em palavras de todos os dias: o primeiro filme do ano, quantos se viram, o melhor
// mês, os géneros, o filme e a série mais vistos, as caras, os países, a idade de cinema e o
// perfil. Os números vêm de retrospetiva() (estatisticas.js); aqui só se desenha.

import { posterDe } from '/estatisticas.js';

const FUNDO = '#121214';
const APAGADO = '#3d3858';
const DESTAQUE = '#8f84ea';
const SERIE = '#e76624';
const GRELHA = 'rgba(255,255,255,0.14)';
const TINTA = '#f4f4f5';
const TINTA_2 = '#a1a1aa';

let ctx = null; // { textos(), esc, link(filme), tituloAbrir(filme), bolinha(filme), cara(nome, papel), procurarCaras(pessoas) }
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
  ctx.procurarCaras(carasDe(dados).map(([papel, nome]) => ({ nome, papel })));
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
// Quem mais aparece nos títulos do ano: [papel, nome, em quantos, rótulo].
const carasDe = (r) => [r.ator && ['ator', ...r.ator, t().retro_no_ecra], r.realizador && ['realizador', ...r.realizador, t().retro_camara]].filter(Boolean);
// O que há de um género, de uma pessoa…: "3 filmes e 2 séries".
const quantosTitulos = (lista) => {
  const series = lista.filter((x) => x.tipo === 'series').length;
  const filmes = lista.length - series;
  return [filmes && t().filmes(filmes), series && t().series(series)].filter(Boolean).reduce((a, b) => t().e_tambem(a, b));
};
const comEstes = (r, campo, nome) => [...r.series, ...r.filmes].filter((x) => x[campo]?.includes(nome));
// Uma lista curta, em pastilhas: [[nome, quantos]].
const pastilhas = (lista, atraso) => `<ul class="retro-pastilhas">${lista.map(([nome, n], i) => `<li class="surgir" style="--a:${atraso + i * 0.5}">${esc(nome)} <b>${t().numero(n)}</b></li>`).join('')}</ul>`;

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

  // 2. O primeiro filme do ano.
  const [primeiro] = r.filmes;
  if (primeiro) {
    lista.push({
      tom: 'laranja',
      html: `<p class="retro-pre surgir">${esc(tt.retro_primeiro_pre)}</p>
        <a class="retro-top-1 surgir" style="--a:1" href="${esc(ctx.link(primeiro))}" title="${esc(ctx.tituloAbrir(primeiro))}">${capaGrande(primeiro)}
          <span class="retro-top-nome">${esc(primeiro.nome)}</span><span class="retro-top-porque">${esc(tt.diaMes(primeiro.quando, opcoes.fuso))}</span></a>`,
    });
  }

  // 3. Os números: filmes e episódios lado a lado, as horas, e a comparação com o ano anterior
  // (com menos de 3 filmes nesse ano, a conta era nova).
  const dif = r.total - r.anoAntes;
  const comparar = r.anoAntes < 3 || !r.total ? '' : !dif ? tt.retro_igual_a(r.ano - 1) : tt[dif > 0 ? 'retro_mais_que' : 'retro_menos_que'](tt.filmes(Math.abs(dif)), r.ano - 1);
  const numeros = [r.total && [r.total, tt.filme_palavra(r.total)], r.episodios && [r.episodios, tt.episodio_palavra(r.episodios)]].filter(Boolean);
  const dias = Math.round(horas / 24);
  lista.push({
    tom: 'azul',
    html: `<p class="retro-pre surgir">${esc(tt.retro_total_pre(r.ano))}</p>
      <div class="retro-numeros">${numeros.map(([n, palavra], i) => `<h2 class="retro-numero surgir" style="--a:${1 + i}"><span data-contar="${n}">${tt.numero(n)}</span> <small>${esc(palavra)}</small></h2>`).join('')}</div>
      ${horas ? `<p class="retro-sub surgir" style="--a:3">${esc([tt.retro_ao_todo(`${tt.numero(horas)} ${tt.retro_horas_palavra(horas)}`), dias > 1 && tt.t_dias_seguidos(tt.numero(dias))].filter(Boolean).join(' · '))}</p>` : ''}
      ${comparar ? `<p class="retro-sub surgir" style="--a:3.5"><strong>${esc(maiuscula(comparar))}</strong></p>` : ''}
      ${filaDeCapas([...r.series.slice(0, 3), ...r.top], 4)}
      ${opcoes.notaSeries && r.episodios ? `<p class="retro-rodape surgir" style="--a:6">${esc(tt.retro_nota_series)}</p>` : ''}`,
  });

  // 4. O mês com mais filmes, com os outros ao lado.
  const maximo = Math.max(...r.meses);
  if (r.total >= 3 && r.meses.filter(Boolean).length > 1) {
    const melhor = r.meses.indexOf(maximo);
    lista.push({
      tom: 'verde',
      html: `<p class="retro-pre surgir">${esc(tt.retro_mes_pre)}</p>
        <h2 class="retro-destaque surgir" style="--a:1">${esc(maiuscula(tt.meses[melhor]))}</h2>
        <p class="retro-sub surgir" style="--a:2">${esc(tt.filmes(maximo))}</p>
        <div class="retro-meses surgir" style="--a:3" role="img" aria-label="${esc(r.meses.map((n, i) => `${tt.meses[i]}: ${n}`).join(', '))}">${r.meses.map((n, i) => `<span${i === melhor ? ' class="melhor"' : ''}><b>${n || ''}</b><i style="height:${Math.round((n / maximo) * 100)}%"></i><small>${esc([...tt.mesesCurtos[i]].slice(0, 3).join(''))}</small></span>`).join('')}</div>
        ${r.sequencia >= 3 ? `<p class="retro-rodape surgir" style="--a:4">${esc(tt.retro_recorde(r.sequencia))}</p>` : ''}`,
    });
  }

  // 5. O género mais visto, e os quatro seguintes.
  const g = r.generos[0];
  if (g) {
    lista.push({
      tom: 'laranja',
      html: `<p class="retro-pre surgir">${esc(tt.retro_generos_pre)}</p>
        <h2 class="retro-destaque surgir" style="--a:1">${esc(tt.genero(g.nome))}</h2>
        <p class="retro-sub surgir" style="--a:2">${esc(quantosTitulos([...g.filmes, ...g.series]))}</p>
        ${r.generos.length > 1 ? pastilhas(r.generos.slice(1, 5).map((x) => [tt.genero(x.nome), x.filmes.length + x.series.length]), 3) : ''}
        ${filaDeCapas([...g.series.slice(0, 2), ...r.top.filter((f) => g.filmes.includes(f)), ...g.filmes.filter((f) => !r.top.includes(f))], 4)}
        ${r.generos.length > 5 ? `<p class="retro-rodape surgir" style="--a:7">${esc(tt.retro_generos_todos(r.generos.length))}</p>` : ''}`,
    });
  }

  // 6 e 7. O filme mais visto (só se algum foi visto mais do que uma vez) e a série.
  if (r.maisVistos.length) lista.push({ tom: 'magenta', html: podio(tt.retro_filme_pre, r.maisVistos, vistoVezes) });
  if (r.series.length) lista.push({ tom: 'verde', html: podio(tt.retro_serie_pre, r.series.slice(0, 4), (s) => tt.episodios(s.episodiosAno)) });

  // 8. As caras: o ator e o realizador de mais títulos.
  const caras = carasDe(r);
  if (caras.length) {
    lista.push({
      tom: 'azul',
      html: `<p class="retro-pre surgir">${esc(tt.retro_caras_pre)}</p>
        <div class="retro-caras">${caras.map(([papel, nome, , rotulo], i) => `<div class="surgir" style="--a:${1 + i}">${ctx.cara(nome, papel)}
          <span class="retro-resumo-rotulo">${esc(rotulo)}</span><strong>${esc(nome)}</strong><span class="retro-top-porque">${esc(quantosTitulos(comEstes(r, papel === 'ator' ? 'elenco' : 'realizadores', nome)))}</span></div>`).join('')}</div>`,
    });
  }

  // 9. De quantos países, e os cinco com mais títulos.
  if (r.paises.length > 1) {
    lista.push({
      tom: 'magenta',
      html: `<p class="retro-pre surgir">${esc(tt.retro_paises_pre)}</p>
        <h2 class="retro-destaque surgir" style="--a:1">${esc(tt.retro_paises(r.paises.length))}</h2>
        ${pastilhas(r.paises.slice(0, 5).map(([p, n]) => [tt.pais(p), n]), 2)}`,
    });
  }

  // 10. A idade de cinema, pelos anos em que estrearam os títulos.
  if (r.idade) {
    lista.push({
      tom: 'laranja',
      html: `<p class="retro-pre surgir">${esc(tt.retro_idade_pre)}</p>
        <h2 class="retro-destaque surgir" style="--a:1">${esc(tt.retro_idade(r.idade.idade))}</h2>
        <p class="retro-sub surgir" style="--a:2">${esc(tt.retro_idade_nota(r.idade.meio, r.idade.idade))}</p>`,
    });
  }

  // 11. O perfil de quem vê, com o gráfico que mostra quanto há de cada um.
  if (r.perfil) {
    lista.push({
      tom: 'noite',
      html: `<p class="retro-pre surgir">${esc(tt.retro_perfil_pre)}</p>
        <h2 class="retro-destaque surgir" style="--a:1">${esc(tt[`retro_p_${r.perfil}`])}</h2>
        <p class="retro-sub surgir" style="--a:2">${esc(tt[`retro_p_${r.perfil}_nota`])}</p>
        ${graficoPerfil(r)}`,
    });
  }

  // 12. O resumo, para guardar como imagem.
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

// O primeiro em grande, ao centro, e os seguintes por baixo. Cada um abre na sua app.
function podio(titulo, lista, detalhe) {
  const [f, ...resto] = lista;
  return `<p class="retro-pre surgir">${esc(titulo)}</p>
    <div class="retro-top">
      <a class="retro-top-1 surgir" style="--a:1" href="${esc(ctx.link(f))}" title="${esc(ctx.tituloAbrir(f))}">${capaGrande(f)}
        <span class="retro-top-nome">${esc(f.nome)}</span><span class="retro-top-porque">${esc(detalhe(f))}</span></a>
      ${resto.length ? `<ol class="retro-top-resto">${resto.map((x, i) => `<li class="surgir" style="--a:${2 + i}">
        <a href="${esc(ctx.link(x))}" title="${esc(ctx.tituloAbrir(x))}"><b>${i + 2}</b>${capaPequena(x)}<span><span>${esc(x.nome)}</span><small>${esc(detalhe(x))}</small></span></a></li>`).join('')}</ol>` : ''}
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
  // Recortado à volta dos nomes, com a mesma folga dos dois lados: o centro do gráfico fica no
  // centro do ecrã.
  const meia = Math.ceil(Math.max(...nomes.map((n) => Math.max(c - n.esquerda, n.esquerda + n.largura - c))));
  const x0 = c - meia;
  const w = 2 * meia;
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
    linhas: [
      r.generos[0] && [tt.retro_c_genero, tt.genero(r.generos[0].nome)],
      r.perfil && [tt.retro_perfil_pre, tt[`retro_p_${r.perfil}`]],
      r.ator && [tt.retro_no_ecra, r.ator[0]],
      r.idade && [tt.retro_idade_pre, tt.retro_idade(r.idade.idade)],
    ].filter(Boolean),
    capas: [
      r.maisVistos[0] && [tt.retro_c_filme, r.maisVistos[0], vistoVezes(r.maisVistos[0])],
      r.series[0] && [tt.retro_c_serie, r.series[0], tt.episodios(r.series[0].episodiosAno)],
    ].filter(Boolean),
  };
}

function resumoHtml(r) {
  const tt = t();
  const { numeros, linhas, capas } = resumo(r);
  return `<div class="retro-resumo surgir">
      <div class="retro-resumo-topo"><span class="retro-resumo-marca">Pirate Stats</span><span class="retro-resumo-ano">${r.ano}</span></div>
      <div class="retro-resumo-numeros">${numeros.map(([n, palavra]) => `<div><strong>${esc(n)}</strong><span>${esc(palavra)}</span></div>`).join('')}</div>
      ${capas.length ? `<div class="retro-resumo-capas">${capas.map(([rotulo, f, detalhe]) => `<div>${capaGrande(f)}<span class="retro-resumo-rotulo">${esc(rotulo)}</span><strong>${esc(f.nome)}</strong><span class="retro-resumo-rotulo">${esc(detalhe)}</span></div>`).join('')}</div>` : ''}
      <dl class="retro-resumo-linhas">${linhas.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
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

  // Tudo ao centro, em colunas iguais: centro(i, n) é o meio da coluna i de n.
  const centro = (i, n) => M + ((W - 2 * M) / n) * (i + 0.5);
  g.textAlign = 'center';
  escrever('Pirate Stats · piratestats.stream', W / 2, 84, W - 2 * M, { peso: 700, tamanho: 28, cor: TINTA_2 });
  escrever(r.ano, W / 2, 244, W, { peso: 800, tamanho: 180 });
  escrever(tt.retro_capa_titulo, W / 2, 304, W - 2 * M, { peso: 700, tamanho: 40, minimo: 30 });

  // Os números, lado a lado.
  const { numeros, linhas, capas } = resumo(r);
  numeros.forEach(([n, palavra], i) => {
    const largura = (W - 2 * M) / numeros.length - 24;
    escrever(n, centro(i, numeros.length), 430, largura, { peso: 800, tamanho: 96, minimo: 48 });
    escrever(palavra, centro(i, numeros.length), 474, largura, { tamanho: 32, minimo: 24, cor: TINTA_2 });
  });

  // O filme e a série mais vistos, com as capas. Sem nenhum, as linhas sobem.
  const imagens = await Promise.all(capas.map(([, f]) => carregarCapa(f)));
  const LC = 230;
  const HC = 345;
  capas.forEach(([rotulo, f, detalhe], i) => {
    const meio = centro(i, capas.length);
    const x = meio - LC / 2;
    const y = 526;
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
    escrever(rotulo, meio, y + HC + 42, 440, { tamanho: 26, cor: TINTA_2 });
    escrever(f.nome, meio, y + HC + 84, 440, { peso: 800, tamanho: 38, minimo: 28 });
    escrever(detalhe, meio, y + HC + 120, 440, { tamanho: 26, cor: TINTA_2 });
  });
  // As outras, em linhas de duas; uma que fique sozinha vai para o meio.
  const yLinhas = capas.length ? 1078 : 640;
  linhas.forEach(([k, v], i) => {
    const x = i === linhas.length - 1 && i % 2 === 0 ? W / 2 : centro(i % 2, 2);
    const y = yLinhas + Math.floor(i / 2) * 128;
    escrever(k, x, y, 440, { tamanho: 26, cor: TINTA_2 });
    escrever(v, x, y + 46, 440, { peso: 800, tamanho: 40, minimo: 28 });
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
