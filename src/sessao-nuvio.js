// A sessão do Nuvio de cada extensão instalada.
//
// O Nuvio troca a chave de renovar sempre que ela é usada, por isso não pode ir dentro do
// link, como a do Stremio (que é sempre a mesma): fica guardada aqui, num Durable Object por
// extensão. O link leva um segredo feito ao acaso, e é dele que saem o nome do objeto e a
// chave que decifra o que ele guarda. O segredo não fica guardado no servidor: só com o que
// aqui está, sem o link, não se consegue ler nada.
//
// Guarda a sessão, o perfil, o fuso horário e a língua. O histórico não se guarda: fica uns
// minutos em memória, porque as aplicações pedem as filas todas ao mesmo tempo. O que está
// guardado apaga-se quando a sessão termina, ou ao fim de 180 dias sem uso.

import { DurableObject } from 'cloudflare:workers';
import { comSessao, historico, lerHistorico, terminarSessao } from '../public/nuvio.js';
import { chaveDe, cifrar, decifrar, paraBase64 } from './cifra.js';

const EM_MEMORIA = 5 * 60 * 1000;
const SEM_USO = 180 * 24 * 60 * 60 * 1000;

export const segredoNovo = () => paraBase64(crypto.getRandomValues(new Uint8Array(32)));

// Chama uma função do objeto de um link, pelo segredo que ele leva.
export async function naSessao(env, segredo, funcao, ...dados) {
  const nome = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`objeto:${segredo}`));
  return env.SESSOES_NUVIO.getByName(paraBase64(new Uint8Array(nome)))[funcao](segredo, ...dados);
}

export class SessaoNuvio extends DurableObject {
  #dados = null; // { sessao: { acesso, renovar, expira }, perfil, fuso, lingua }
  #lido = null; // { ate, promessa }: o último histórico, ou o que está a ser lido

  // Uma extensão nova: só fica guardada depois de se confirmar que a sessão lê o histórico.
  // Devolve false se o Nuvio a recusar.
  async criar(segredo, dados) {
    let h;
    try {
      h = await historico(dados.sessao.acesso, dados.perfil);
    } catch (e) {
      if (e.estado === 401 || e.estado === 403) return false;
      throw e;
    }
    this.#dados = dados;
    this.#lido = { ate: Date.now() + EM_MEMORIA, promessa: Promise.resolve(lerHistorico(h)) };
    await this.#guardar(segredo);
    return true;
  }

  // O fuso e a língua da extensão, ou null se a sessão já terminou.
  async definicoes(segredo) {
    const d = await this.#abrir(segredo);
    return d && { fuso: d.fuso, lingua: d.lingua };
  }

  // Muda o fuso ou a língua sem mudar o link. Devolve false se a sessão já terminou.
  async mudar(segredo, { fuso, lingua }) {
    if (!await this.historico(segredo)) return false;
    this.#dados.fuso = fuso || this.#dados.fuso;
    this.#dados.lingua = lingua || this.#dados.lingua;
    await this.#guardar(segredo);
    return true;
  }

  // { filmes, series, emCurso, fuso, lingua }, ou null se a sessão já terminou.
  async historico(segredo) {
    if (!this.#lido || Date.now() > this.#lido.ate) {
      const lido = { ate: Date.now() + EM_MEMORIA, promessa: this.#ler(segredo) };
      this.#lido = lido;
      lido.promessa.catch(() => { if (this.#lido === lido) this.#lido = null; });
    }
    const h = await this.#lido.promessa;
    return h && this.#dados && { ...h, fuso: this.#dados.fuso, lingua: this.#dados.lingua };
  }

  // Desligar a extensão: esquece tudo e termina a sessão também do lado do Nuvio.
  async desligar(segredo) {
    const d = await this.#abrir(segredo);
    await this.#esquecer();
    try {
      if (d) await comSessao(d.sessao, () => {}, terminarSessao);
    } catch { /* já tinha terminado, ou o Nuvio não respondeu: a chave já cá não está */ }
  }

  async alarm() {
    await this.#esquecer();
  }

  async #ler(segredo) {
    const d = await this.#abrir(segredo);
    if (!d) return null;
    try {
      return lerHistorico(await comSessao(d.sessao, () => this.#guardar(segredo), (acesso) => historico(acesso, d.perfil)));
    } catch (e) {
      if (!e.sessaoAcabou) throw e; // o Nuvio em baixo, por exemplo: a sessão continua a servir
      await this.#esquecer();
      return null;
    }
  }

  async #abrir(segredo) {
    if (!this.#dados) {
      const guardado = await this.ctx.storage.get('dados');
      if (guardado) this.#dados = await decifrar(await chaveDe(`dados:${segredo}`), guardado);
    }
    return this.#dados;
  }

  // Também quando a sessão se renova, o que acontece enquanto a extensão se usa: é o que
  // adia o alarme que a apaga.
  async #guardar(segredo) {
    if (!this.#dados) return; // desligada entretanto
    await this.ctx.storage.put('dados', await cifrar(await chaveDe(`dados:${segredo}`), this.#dados));
    await this.ctx.storage.setAlarm(Date.now() + SEM_USO);
  }

  async #esquecer() {
    this.#dados = null;
    this.#lido = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
