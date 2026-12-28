// As caras e os perfis dos realizadores e atores. O Cinemeta só dá os nomes; a
// fotografia, uma linha sobre a pessoa e a página dela vêm da Wikipédia, que não
// pede chave. À Wikipédia só se mandam os nomes que aparecem no painel.

const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php';
const WIKIDATA = 'https://www.wikidata.org/w/api.php';
const DIA = 24 * 60 * 60 * 1000;
const VALIDADE = 60 * DIA; // depois disso, procura-se outra vez
const MAX_POR_PEDIDO = 50; // o limite das duas API

// A Wikipédia e a Wikidata de cada língua do site.
export const wikiDe = (lingua) => (lingua === 'br' ? 'pt' : lingua);

// O nome sozinho pode ser de outra pessoa ("Steve McQueen" é o ator e não o
// realizador), por isso a descrição da página tem de dizer que é quem se procura.
// `certo`: a profissão certa; `serve`: outra do mesmo meio, quando não há melhor.
const PAPEIS = {
  realizador: {
    certo: /\b(directors?|filmmakers?|animators?)\b/i,
    alternativas: ['director', 'filmmaker', 'film director'],
  },
  ator: {
    certo: /\b(actors?|actress(es)?|comedians?)\b/i,
    alternativas: ['actor', 'actress'],
  },
};
const SERVE = /\b(actors?|actress(es)?|comedians?|directors?|filmmakers?|animators?|screenwriters?|producers?|entertainers?|performers?|singers?|rappers?|musicians?|dancers?|models?|wrestlers?|martial artists?|television (presenter|personality|host)s?)\b/i;

export const chavePessoa = (nome, papel) => `${papel}|${nome}`;
const semParenteses = (x) => x.replace(/\s*\([^)]*\)\s*$/, '');
const igual = (a, b) => {
  const s = (x) => x.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
  return s(a) === s(b);
};
const fotoSegura = (u) => (/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(u || '') ? u : null);

async function pedir(api, parametros) {
  const r = await fetch(`${api}?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...parametros })}`, {
    credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(j.error.code);
  return j;
}

const aosPoucos = (lista) => Array.from({ length: Math.ceil(lista.length / MAX_POR_PEDIDO) }, (_, i) => lista.slice(i * MAX_POR_PEDIDO, (i + 1) * MAX_POR_PEDIDO));

// As páginas com estes títulos: Map(título pedido → { titulo, descricao, foto, ficheiro, item }).
async function paginas(titulos) {
  const achadas = new Map();
  for (const lote of aosPoucos([...new Set(titulos)])) {
    const { query = {} } = await pedir(WIKIPEDIA, {
      action: 'query', redirects: '1', titles: lote.join('|'),
      prop: 'pageimages|description|pageprops', piprop: 'thumbnail|name', pithumbsize: '250', pilimit: '50', ppprop: 'wikibase_item',
    });
    const outroNome = new Map([...(query.normalized || []), ...(query.redirects || [])].map((x) => [x.from, x.to]));
    const porTitulo = new Map((query.pages || []).map((p) => [p.title, p]));
    for (const pedido of lote) {
      let titulo = pedido;
      for (let i = 0; i < 4 && outroNome.has(titulo); i++) titulo = outroNome.get(titulo);
      const p = porTitulo.get(titulo);
      if (!p || p.missing) continue;
      const foto = fotoSegura(p.thumbnail?.source);
      achadas.set(pedido, { titulo: p.title, descricao: p.description || '', foto, ficheiro: foto && p.pageimage || null, item: p.pageprops?.wikibase_item || null });
    }
  }
  return achadas;
}

// Procura estas pessoas ([{ nome, papel }]) e junta-as à `cache`:
// { "papel|nome": { q, titulo, foto, ficheiro, item, sobre: { língua: [descrição, página] } } },
// ou só { q } quando não se encontrou ninguém. Devolve se a cache mudou.
export async function procurarPessoas(pessoas, lingua, cache, agora = Date.now()) {
  const wiki = wikiDe(lingua);
  const valida = (c) => c && agora - c.q < VALIDADE;
  let mudou = false;

  const faltam = pessoas.filter((p) => !valida(cache[chavePessoa(p.nome, p.papel)]));
  if (faltam.length) {
    const pelosNomes = await paginas(faltam.map((p) => p.nome));
    const duvidas = faltam.filter((p) => !PAPEIS[p.papel].certo.test(pelosNomes.get(p.nome)?.descricao));
    const comProfissao = (p) => PAPEIS[p.papel].alternativas.map((a) => `${p.nome} (${a})`);
    const pelaProfissao = duvidas.length ? await paginas(duvidas.flatMap(comProfissao)) : new Map();
    for (const p of faltam) {
      let achada = pelosNomes.get(p.nome);
      if (duvidas.includes(p)) {
        // "Michael Jordan (actor)" leva a "Michael B. Jordan", que é outra pessoa: o nome tem de ser o mesmo.
        achada = comProfissao(p).map((x) => pelaProfissao.get(x))
          .find((x) => x && igual(semParenteses(x.titulo), p.nome) && PAPEIS[p.papel].certo.test(x.descricao))
          || (SERVE.test(achada?.descricao) ? achada : null);
      }
      cache[chavePessoa(p.nome, p.papel)] = achada
        ? { q: agora, ...achada, sobre: { en: [achada.descricao, `https://en.wikipedia.org/wiki/${encodeURIComponent(achada.titulo.replace(/ /g, '_'))}`] } }
        : { q: agora };
      mudou = true;
    }
  }

  // Na língua do painel: a descrição e a página, quando existem.
  const porTraduzir = pessoas.map((p) => cache[chavePessoa(p.nome, p.papel)]).filter((c) => c?.item && !c.sobre[wiki]);
  for (const lote of aosPoucos([...new Set(porTraduzir.map((c) => c.item))])) {
    const { entities = {} } = await pedir(WIKIDATA, {
      action: 'wbgetentities', ids: lote.join('|'), props: 'descriptions|sitelinks/urls', languages: wiki, sitefilter: `${wiki}wiki`,
    });
    for (const c of porTraduzir) {
      const e = entities[c.item];
      if (!e) continue;
      const url = e.sitelinks?.[`${wiki}wiki`]?.url;
      c.sobre[wiki] = [e.descriptions?.[wiki]?.value || null, url?.startsWith(`https://${wiki}.wikipedia.org/`) ? url : null];
      mudou = true;
    }
  }
  return mudou;
}

// O que mostrar de uma pessoa: { foto, descricao, linguaDescricao, pagina, creditos }, ou null.
export function perfilDaPessoa(cache, nome, papel, lingua) {
  const c = cache[chavePessoa(nome, papel)];
  if (!c?.titulo) return null;
  const wiki = wikiDe(lingua);
  const [descricao, pagina] = c.sobre[wiki] || [];
  return {
    foto: c.foto,
    descricao: descricao || c.sobre.en[0],
    linguaDescricao: descricao ? wiki : 'en',
    pagina: pagina || c.sobre.en[1],
    creditos: c.ficheiro ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(c.ficheiro)}` : null,
  };
}
