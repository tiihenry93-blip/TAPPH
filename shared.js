/* ============================================================================
   STUDIO BEAUTÉ — shared.js
   ----------------------------------------------------------------------------
   Camada compartilhada de dados e utilitários usada por admin.html e
   login.html.

   Responsabilidades:
   0) Expor um objeto DB simples — wrapper de localStorage com get/set/remove —
      usado por login.html (sessão de acesso) e por admin.html (logout).

   1) Ler/escrever COLABORADORES no mesmo formato usado por colaboradores.html:
        { id:number, nome, email, whatsapp, admissao, servicos:[{nome,valor}], comissao? }

   2) Ler AGENDAMENTOS de duas fontes e devolver uma lista UNIFICADA no formato
      que admin.html espera:
        {
          id:number, clienteNome, clienteWpp, clienteEmail,
          colaboradorId:number, servico:string, valor:number,
          data:'YYYY-MM-DD', hora:'HH:MM', status, pagamento, obs, origem
        }

      Fonte A — "agendamentos" (gerado por agendamento.html, o portal do
                cliente). Cada registro pode ter MÚLTIPLOS serviços; aqui cada
                serviço é "explodido" em uma linha própria (mesmo cliente,
                data, hora e profissional), pois o admin trabalha com um
                serviço por linha.

      Fonte B — "agendamentos_admin" (criados/editados manualmente dentro do
                próprio admin, via modal "+ Novo Agendamento"). Ficam em uma
                chave separada para nunca sobrescrever ou corromper os dados
                gerados pelo portal do cliente.

   3) Expor funções utilitárias de formatação usadas em várias telas do admin:
        fmtBRL, fmtData, statusLabel, statusColor, pagLabel, nextId

   IMPORTANTE: agendamento.html (portal do cliente) é INDEPENDENTE e não
   carrega este arquivo — ele continua se virando com suas próprias funções.
   Este shared.js é consumido por admin.html e login.html.
   ============================================================================ */

(function () {
  'use strict';

  const KEY_COLABORADORES = 'colaboradores';
  const KEY_AG_CLIENTE     = 'agendamentos';        // gerado pelo portal do cliente
  const KEY_AG_ADMIN       = 'agendamentos_admin';  // criado/editado dentro do admin

  /* ---------------------------------------------------------------------- *
   * 0. DB — wrapper simples de localStorage (usado por login.html/admin.html)
   * ---------------------------------------------------------------------- */

  const DB = {
    get(key) {
      try {
        const raw = localStorage.getItem(key);
        if (raw === null) return null;
        try { return JSON.parse(raw); } catch { return raw; } // tolera valor não-JSON
      } catch (e) {
        console.error('[shared.js] DB.get falhou para a chave', key, e);
        return null;
      }
    },
    set(key, value) {
      try {
        if (value === null || value === undefined) {
          localStorage.removeItem(key);
        } else {
          localStorage.setItem(key, JSON.stringify(value));
        }
        return true;
      } catch (e) {
        console.error('[shared.js] DB.set falhou para a chave', key, e);
        return false;
      }
    },
    remove(key) {
      try {
        localStorage.removeItem(key);
        return true;
      } catch (e) {
        console.error('[shared.js] DB.remove falhou para a chave', key, e);
        return false;
      }
    }
  };

  /* ---------------------------------------------------------------------- *
   * 1. COLABORADORES
   * ---------------------------------------------------------------------- */

  function getColabs() {
    try {
      const raw = localStorage.getItem(KEY_COLABORADORES);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error('[shared.js] Erro ao ler colaboradores:', e);
      return [];
    }
  }

  // Busca um colaborador pelo e-mail cadastrado (comparação case-insensitive,
  // ignorando espaços extras). Usada por colab.html para identificar qual
  // colaborador está logado a partir do e-mail gravado na sessão.
  // Retorna null se nenhum colaborador tiver esse e-mail (ex: e-mail digitado
  // no login não corresponde a nenhum cadastro — login.html não valida isso).
  function getColabPorEmail(email) {
    if (!email) return null;
    const alvo = String(email).trim().toLowerCase();
    if (!alvo) return null;
    return getColabs().find((c) => String(c.email || '').trim().toLowerCase() === alvo) || null;
  }

  function salvarColabs(lista) {
    try {
      localStorage.setItem(KEY_COLABORADORES, JSON.stringify(lista));
      return true;
    } catch (e) {
      console.error('[shared.js] Erro ao salvar colaboradores:', e);
      return false;
    }
  }

  // Cria ou atualiza um colaborador (usado pelo modal de colaborador do admin)
  function salvarColab(colab) {
    const lista = getColabs();
    const idx = lista.findIndex((c) => c.id === colab.id);
    if (idx >= 0) {
      lista[idx] = { ...lista[idx], ...colab };
    } else {
      lista.push(colab);
    }
    salvarColabs(lista);
    return colab;
  }

  function deletarColab(id) {
    const lista = getColabs().filter((c) => c.id !== id);
    salvarColabs(lista);
  }

  /* ---------------------------------------------------------------------- *
   * 2. AGENDAMENTOS — leitura das fontes brutas
   * ---------------------------------------------------------------------- */

  function lerAgClienteBruto() {
    try {
      const raw = localStorage.getItem(KEY_AG_CLIENTE);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error('[shared.js] Erro ao ler agendamentos do cliente:', e);
      return [];
    }
  }

  function lerAgAdminBruto() {
    try {
      const raw = localStorage.getItem(KEY_AG_ADMIN);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error('[shared.js] Erro ao ler agendamentos do admin:', e);
      return [];
    }
  }

  function salvarAgAdminBruto(lista) {
    try {
      localStorage.setItem(KEY_AG_ADMIN, JSON.stringify(lista));
      return true;
    } catch (e) {
      console.error('[shared.js] Erro ao salvar agendamentos do admin:', e);
      return false;
    }
  }

  // Encontra o id numérico do colaborador a partir do nome salvo no
  // agendamento do cliente (já que o portal guarda profissionalNome).
  // Tolera também profissionalId já numérico, caso exista.
  function resolverColaboradorId(agendamentoCliente, colabs) {
    if (agendamentoCliente.profissionalId != null) {
      const porId = colabs.find((c) => String(c.id) === String(agendamentoCliente.profissionalId));
      if (porId) return porId.id;
    }
    if (agendamentoCliente.profissionalNome) {
      const porNome = colabs.find((c) => c.nome === agendamentoCliente.profissionalNome);
      if (porNome) return porNome.id;
    }
    return null; // "Qualquer profissional disponível" ou profissional não encontrado
  }

  // Gera um id numérico estável e único para cada serviço "explodido" de um
  // agendamento do cliente, derivando do timestamp de criação + índice do
  // serviço, para não colidir e não mudar entre re-renderizações.
  function idDerivadoCliente(agendamentoCliente, indiceServico) {
    const base = agendamentoCliente.id || agendamentoCliente.criadoEm || String(Math.random());
    let hash = 0;
    const str = String(base) + '_' + indiceServico;
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return hash;
  }

  /*
    Traduz um agendamento criado pelo portal do cliente (agendamento.html)
    em N linhas no formato do admin (uma por serviço selecionado).

    Formato de origem (agendamento.html):
      {
        id, criadoEm,
        servicos: [{ nome, categoria, valor }, ...],
        profissionalId, profissionalNome,
        data, hora, pagamento, total, status
      }
  */
  function traduzirAgendamentoCliente(raw, colabs) {
    const colaboradorId = resolverColaboradorId(raw, colabs);
    const servicos = Array.isArray(raw.servicos) && raw.servicos.length
      ? raw.servicos
      : [{ nome: raw.servico || 'Serviço', valor: raw.valor || raw.total || 0 }];

    return servicos.map((s, idx) => ({
      id: idDerivadoCliente(raw, idx),
      clienteNome: raw.clienteNome || raw.cliente?.nome || 'Cliente não identificado',
      clienteWpp: raw.clienteWpp || raw.cliente?.whatsapp || '',
      clienteEmail: raw.clienteEmail || raw.cliente?.email || '',
      colaboradorId: colaboradorId,
      colaboradorNomeOriginal: raw.profissionalNome || null, // fallback de exibição
      servico: s.nome,
      valor: Number(s.valor) || 0,
      data: raw.data,
      hora: raw.hora,
      status: raw.status || 'confirmado',
      pagamento: raw.pagamento || '',
      obs: raw.obs || '',
      origem: 'cliente',
      origemId: raw.id, // id original do agendamento agrupado (para editar/excluir o grupo todo)
    }));
  }

  /*
    Agendamentos criados manualmente no admin já vêm prontos no formato
    final — apenas garantimos os campos default e marcamos a origem.
  */
  function normalizarAgendamentoAdmin(raw) {
    return {
      id: raw.id,
      clienteNome: raw.clienteNome || 'Cliente não identificado',
      clienteWpp: raw.clienteWpp || '',
      clienteEmail: raw.clienteEmail || '',
      colaboradorId: raw.colaboradorId != null ? Number(raw.colaboradorId) : null,
      servico: raw.servico || 'Serviço',
      valor: Number(raw.valor) || 0,
      data: raw.data,
      hora: raw.hora,
      status: raw.status || 'pendente',
      pagamento: raw.pagamento || '',
      obs: raw.obs || '',
      origem: 'admin',
    };
  }

  /*
    Lista unificada e ordenada de TODOS os agendamentos (cliente + admin),
    já no formato que o restante do admin.html consome.
  */
  function getAgendamentos() {
    const colabs = getColabs();

    const doCliente = lerAgClienteBruto()
      .filter((a) => a && a.data && a.hora)
      .flatMap((a) => traduzirAgendamentoCliente(a, colabs));

    const doAdmin = lerAgAdminBruto()
      .filter((a) => a && a.data && a.hora)
      .map(normalizarAgendamentoAdmin);

    return [...doCliente, ...doAdmin];
  }

  /*
    Remove apenas o SERVIÇO correspondente de dentro do agendamento agrupado
    original do cliente (e, se for o último serviço daquele agendamento,
    remove o agendamento inteiro). Função auxiliar reaproveitada tanto por
    deletarAgendamento() quanto por salvarAgendamento() (quando uma edição
    "substitui" um item de origem cliente por uma versão administrativa).
  */
  function removerServicoDeOrigemCliente(id) {
    const colabs = getColabs();
    const brutoCliente = lerAgClienteBruto();
    let encontrou = false;

    for (const original of brutoCliente) {
      const traduzidos = traduzirAgendamentoCliente(original, colabs);
      const match = traduzidos.find((t) => t.id === id);
      if (match) {
        const nomeServicoRemover = match.servico;
        original.servicos = (original.servicos || []).filter((s) => s.nome !== nomeServicoRemover);
        encontrou = true;
        break;
      }
    }

    if (!encontrou) return false;

    const restante = brutoCliente.filter((a) => (a.servicos || []).length > 0);
    try {
      localStorage.setItem(KEY_AG_CLIENTE, JSON.stringify(restante));
      return true;
    } catch (e) {
      console.error('[shared.js] Erro ao remover serviço de origem cliente:', e);
      return false;
    }
  }

  /*
    Cria ou atualiza um agendamento via admin (modal "+ Novo Agendamento" /
    "Editar", ou ações rápidas em colab.html como "marcar como concluído").
    Sempre grava na chave separada "agendamentos_admin" — nunca escreve
    diretamente na chave "agendamentos" do portal do cliente.

    Se o id recebido pertencer a um agendamento de ORIGEM CLIENTE (ou seja,
    ainda não existe em agendamentos_admin), a edição é tratada como uma
    SUBSTITUIÇÃO: o serviço correspondente é removido da fonte do cliente
    (para não duplicar a linha no dashboard) e os dados atualizados são
    inseridos como um novo registro administrativo, com um id novo.
  */
  function salvarAgendamento(ag) {
    const lista = lerAgAdminBruto();
    const idx = lista.findIndex((a) => a.id === ag.id);

    if (idx >= 0) {
      // Já é um registro administrativo existente — apenas atualiza.
      lista[idx] = { ...lista[idx], ...ag };
      salvarAgAdminBruto(lista);
      return lista[idx];
    }

    // Não existe ainda em agendamentos_admin. Pode ser uma criação nova OU
    // uma edição de um item que hoje só existe na fonte do cliente.
    const eraDeOrigemCliente = ag.id != null && removerServicoDeOrigemCliente(ag.id);

    const todosIdsAtuais = new Set([...lista.map((a) => a.id), ...getAgendamentos().map((a) => a.id)]);
    if (!ag.id || todosIdsAtuais.has(ag.id) || eraDeOrigemCliente) {
      ag.id = nextId();
    }

    lista.push(ag);
    salvarAgAdminBruto(lista);
    return ag;
  }

  /*
    Remove um agendamento. Quando a origem é o portal do cliente, remove o
    serviço correspondente de dentro do agendamento agrupado original (e, se
    for o último serviço daquele agendamento, remove o agendamento inteiro).
    Quando a origem é o admin, remove diretamente da lista administrativa.
  */
  function deletarAgendamento(id) {
    // Tenta remover da lista administrativa primeiro.
    const adminLista = lerAgAdminBruto();
    const existeNoAdmin = adminLista.some((a) => a.id === id);
    if (existeNoAdmin) {
      salvarAgAdminBruto(adminLista.filter((a) => a.id !== id));
      return;
    }

    // Caso contrário, deve ser um item de origem "cliente".
    removerServicoDeOrigemCliente(id);
  }

  /* ---------------------------------------------------------------------- *
   * 3. UTILITÁRIOS DE FORMATAÇÃO
   * ---------------------------------------------------------------------- */

  function fmtBRL(n) {
    const valor = Number(n) || 0;
    return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function fmtData(iso) {
    if (!iso) return '—';
    const [y, m, d] = String(iso).split('-').map(Number);
    if (!y || !m || !d) return iso;
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString('pt-BR');
  }

  // Escapa texto para inserção segura em innerHTML. Usar SEMPRE que um valor
  // digitado por cliente/colaborador (nome, whatsapp, e-mail, observação,
  // serviço livre etc.) for interpolado em um template de HTML — evita que
  // caracteres como < > " sejam interpretados como marcação/script
  // (proteção contra XSS armazenado, já que agendamento.html é público e
  // não exige login).
  function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const STATUS_LABELS = {
    confirmado: 'Confirmado',
    pendente: 'Pendente',
    concluido: 'Concluído',
    cancelado: 'Cancelado',
    remarcado: 'Remarcado',
  };
  function statusLabel(status) {
    return STATUS_LABELS[status] || (status ? status.charAt(0).toUpperCase() + status.slice(1) : '—');
  }

  const STATUS_COLORS = {
    confirmado: '#3B82C4',
    pendente: '#E5A020',
    concluido: '#5A8A70',
    cancelado: '#B85A50',
    remarcado: '#8B5CF6',
  };
  function statusColor(status) {
    return STATUS_COLORS[status] || '#8A7570';
  }

  const PAG_LABELS = {
    pix: 'Pix',
    credito: 'Crédito',
    debito: 'Débito',
    cartao: 'Cartão',
    dinheiro: 'Dinheiro',
    link: 'Link de Pagamento',
  };
  function pagLabel(pag) {
    return PAG_LABELS[pag] || (pag || '—');
  }

  let _idCounter = Date.now();
  function nextId() {
    _idCounter += 1;
    return _idCounter;
  }

  /* ---------------------------------------------------------------------- *
   * SNAPSHOT / DESFAZER
   * ---------------------------------------------------------------------- *
   * Utilitário genérico usado para oferecer "Desfazer" em ações destrutivas
   * (excluir agendamento, colaborador, cliente etc). Tira uma "foto" do
   * conteúdo bruto das chaves de localStorage informadas ANTES da exclusão;
   * se o usuário clicar em desfazer a tempo, o conteúdo original é
   * restaurado exatamente como estava — não depende de reconstruir a lógica
   * de cada função de remoção, então funciona mesmo para exclusões mais
   * complexas (como um agendamento de origem cliente, em que apagar remove
   * só um serviço de dentro de um registro agrupado).
   * ---------------------------------------------------------------------- */

  function snapshotChaves(chaves) {
    const snap = {};
    chaves.forEach((k) => { snap[k] = localStorage.getItem(k); });
    return snap;
  }

  function restaurarSnapshot(snap) {
    Object.keys(snap).forEach((k) => {
      if (snap[k] === null) localStorage.removeItem(k);
      else localStorage.setItem(k, snap[k]);
    });
  }

  // Mostra um toast com botão "Desfazer". Reaproveita o elemento #toast já
  // existente em admin.html / colab.html / colaboradores.html.
  // - msg: texto a exibir
  // - onDesfazer: função chamada se o usuário clicar em "Desfazer" a tempo
  // - duracaoMs: por quanto tempo a opção de desfazer fica disponível (padrão 5s)
  function toastComDesfazer(msg, onDesfazer, duracaoMs) {
    const t = document.getElementById('toast');
    if (!t) return;
    const dur = duracaoMs || 5000;
    clearTimeout(t._undoTimer);
    t.innerHTML =
      '<span>' + escapeHTML(msg) + '</span>' +
      '<button type="button" class="toast-undo-btn" ' +
      'style="margin-left:12px;background:none;border:none;color:#C9847A;' +
      'font-weight:700;cursor:pointer;font-family:inherit;font-size:inherit;' +
      'text-decoration:underline">Desfazer</button>';
    t.classList.add('show');
    const btn = t.querySelector('.toast-undo-btn');
    btn.onclick = function () {
      clearTimeout(t._undoTimer);
      t.classList.remove('show');
      onDesfazer();
    };
    t._undoTimer = setTimeout(() => { t.classList.remove('show'); }, dur);
  }

  // Verifica se já existe outro agendamento (não cancelado) para o mesmo
  // colaborador, na mesma data e horário. Usada pelo admin e pelo colab
  // antes de salvar um agendamento manual, para evitar sobreposição de
  // horários na agenda do profissional.
  // - ignorarId: id do próprio agendamento (ao editar), para não conflitar
  //   consigo mesmo.
  // Retorna o agendamento conflitante (já no formato unificado) ou null.
  function existeConflitoHorario(data, hora, colaboradorId, ignorarId) {
    if (!data || !hora || colaboradorId == null) return null;
    const conflito = getAgendamentos().find((a) =>
      a.data === data &&
      a.hora === hora &&
      a.colaboradorId === colaboradorId &&
      a.status !== 'cancelado' &&
      a.id !== ignorarId
    );
    return conflito || null;
  }

  /* ---------------------------------------------------------------------- *
   * 4. EXPORTAÇÃO GLOBAL
   * ---------------------------------------------------------------------- */

  window.getColabs = getColabs;
  window.getColabPorEmail = getColabPorEmail;
  window.salvarColab = salvarColab;
  window.deletarColab = deletarColab;

  window.getAgendamentos = getAgendamentos;
  window.salvarAgendamento = salvarAgendamento;
  window.deletarAgendamento = deletarAgendamento;
  window.existeConflitoHorario = existeConflitoHorario;
  window.snapshotChaves = snapshotChaves;
  window.restaurarSnapshot = restaurarSnapshot;
  window.toastComDesfazer = toastComDesfazer;

  window.fmtBRL = fmtBRL;
  window.fmtData = fmtData;
  window.escapeHTML = escapeHTML;
  window.statusLabel = statusLabel;
  window.statusColor = statusColor;
  window.pagLabel = pagLabel;
  window.nextId = nextId;

  window.DB = DB;
})();
