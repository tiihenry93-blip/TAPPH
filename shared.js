/* ============================================================================
   TAPPH — shared.js
   ----------------------------------------------------------------------------
   Camada compartilhada de dados e utilitários usada por admin.html,
   colab.html, colaboradores.html e login.html.

   FASE 2 — ETAPA 1: FUNDAÇÃO MULTI-TENANT (Empresa → Unidade)
   ----------------------------------------------------------------------------
   A entidade raiz deixou de ser "salão" e passa a ser EMPRESA, que possui
   uma ou mais UNIDADES. Toda entidade de negócio (colaboradores, serviços,
   agendamentos, CRM) passa a viver sob uma chave de localStorage isolada por
   empresa: "taph::{empresaId}::{entidade}". Ver bloco "CAMADA MULTI-TENANT"
   logo abaixo para a implementação e o raciocínio completo.

   Responsabilidades:
   0) Expor um objeto DB simples — wrapper de localStorage com get/set/remove —
      usado por login.html (sessão de acesso) e por admin.html (logout).

   0.5) Expor window.Tenant — contexto de empresa/unidade ativa, migração
      automática de dados legados e o gate de permissão centralizado
      (Tenant.pode) que a Etapa 2 (papéis) vai preencher.

   1) Ler/escrever COLABORADORES no mesmo formato usado por colaboradores.html:
        { id:number, nome, email, whatsapp, admissao, servicos:[{nome,valor}],
          comissao?, empresaId, unidadeId, criadoEm, atualizadoEm }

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

   IMPORTANTE: agendamento.html (portal do cliente) continua INDEPENDENTE —
   não carrega este arquivo. Porém, a partir desta etapa, ele resolve a MESMA
   chave namespaced por empresa (via taph_meta) para ler/gravar colaboradores
   e agendamentos, evitando uma bifurcação silenciosa de dados entre o que o
   cliente agenda e o que o admin enxerga. Ver comentário equivalente no
   CONFIG de agendamento.html.
   ============================================================================ */

(function () {
  'use strict';

  /* ==========================================================================
     CAMADA MULTI-TENANT — FUNDAÇÃO (Etapa 1 da Fase 2)
     --------------------------------------------------------------------------
     - taph_meta: ponteiro de bootstrap (qual é a "empresa padrão" criada pela
       migração automática). Usado como fallback enquanto a Etapa 2
       (autenticação real) ainda não atribui empresaId a cada usuário — a
       partir da Etapa 2, a sessão passa a carregar o empresaId real e esta
       camada simplesmente devolve esse valor, sem nenhuma tela precisar mudar.
     - Migração roda UMA VEZ: dados no formato antigo (chaves fixas
       "colaboradores", "agendamentos", "agendamentos_admin",
       "crm_bloqueados", "crm_edicoes") são movidos para dentro de
       "Empresa Padrão > Unidade Principal", preservando IDs e conteúdo. As
       chaves antigas são removidas ao final — uma única fonte de verdade.
     ========================================================================== */

  const META_KEY = 'taph_meta';
  const PREFIXO = 'taph';

  function agora() { return new Date().toISOString(); }

  function lerMeta() {
    try {
      const raw = localStorage.getItem(META_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function salvarMeta(meta) {
    try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch (e) {}
  }

  function chaveEmpresa(empresaId, entidade) {
    return `${PREFIXO}::${empresaId}::${entidade}`;
  }

  function lerArrayBruto(chave) {
    try {
      const raw = localStorage.getItem(chave);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }
  function salvarArrayBruto(chave, lista) {
    try { localStorage.setItem(chave, JSON.stringify(lista)); return true; }
    catch (e) { console.error('[shared.js] Erro ao salvar', chave, e); return false; }
  }

  let _idCounterMeta = Date.now(); // contador próprio de bootstrap, independente do nextId() de negócio
  function idMeta() { _idCounterMeta += 1; return _idCounterMeta; }

  /* ------------------------------------------------------------------------
   * MIGRAÇÃO AUTOMÁTICA — roda uma única vez, na primeira carga desta versão
   * ------------------------------------------------------------------------ */
  function migrarSeNecessario() {
    let meta = lerMeta();
    if (meta && meta.versaoSchema >= 1) return meta; // já migrado, nada a fazer

    const empresaId = idMeta();
    const unidadeId = idMeta();
    const ts = agora();

    // 1) Empresa + Unidade Principal
    const empresas = lerArrayBruto(`${PREFIXO}::empresas`);
    empresas.push({ id: empresaId, nome: 'Meu Salão', slug: 'meu-salao', criadoEm: ts, atualizadoEm: ts });
    salvarArrayBruto(`${PREFIXO}::empresas`, empresas);

    const unidade = {
      id: unidadeId,
      empresaId,
      nome: 'Unidade Principal',
      slug: 'principal',
      principal: true,
      grupoId: null, // reservado para agrupamento regional (franquias/redes) — não usado ainda
      endereco: '',
      whatsapp: '5511963293350', // valor que já existia hardcoded em agendamento.html
      horarioFuncionamento: { abertura: 8, fechamento: 19, intervaloMinutos: 30, fechadoDomingo: true },
      categoriasServico: {
        'CABELO': '✂️', 'MANICURE & PEDICURE': '💅', 'ESTÉTICA FACIAL': '🌸',
        'ESTÉTICA CORPORAL': '🧖', 'RELAXAMENTO & BEM-ESTAR': '🧘', 'BARBEARIA': '🪒'
      },
      criadoEm: ts, atualizadoEm: ts
    };
    salvarArrayBruto(chaveEmpresa(empresaId, 'unidades'), [unidade]);

    // 2) Migrar colaboradores (chave antiga fixa: "colaboradores")
    const colabsMigrados = lerArrayBruto('colaboradores').map((c) => ({
      ...c, empresaId, unidadeId, criadoEm: c.criadoEm || ts, atualizadoEm: ts,
    }));
    salvarArrayBruto(chaveEmpresa(empresaId, 'colaboradores'), colabsMigrados);

    // 3) Migrar agendamentos de origem cliente (chave antiga fixa: "agendamentos")
    const agClienteMigrados = lerArrayBruto('agendamentos').map((a) => ({
      ...a, empresaId, unidadeId, atualizadoEm: ts,
    }));
    salvarArrayBruto(chaveEmpresa(empresaId, 'agendamentos'), agClienteMigrados);

    // 4) Migrar agendamentos criados no admin (chave antiga fixa: "agendamentos_admin")
    const agAdminMigrados = lerArrayBruto('agendamentos_admin').map((a) => ({
      ...a, empresaId, unidadeId, criadoEm: a.criadoEm || ts, atualizadoEm: ts,
    }));
    salvarArrayBruto(chaveEmpresa(empresaId, 'agendamentos_admin'), agAdminMigrados);

    // 5) Migrar overrides do CRM (chaves antigas fixas: "crm_bloqueados", "crm_edicoes")
    try {
      const bloqueadosAntigos = localStorage.getItem('crm_bloqueados');
      if (bloqueadosAntigos !== null) {
        localStorage.setItem(chaveEmpresa(empresaId, 'crm_bloqueados'), bloqueadosAntigos);
      }
      const edicoesAntigas = localStorage.getItem('crm_edicoes');
      if (edicoesAntigas !== null) {
        localStorage.setItem(chaveEmpresa(empresaId, 'crm_edicoes'), edicoesAntigas);
      }
    } catch (e) { console.error('[shared.js] Erro ao migrar overrides de CRM:', e); }

    // 6) Migrar sessão ativa, se houver, para já carregar empresaId/unidadeId
    try {
      const sessaoRaw = localStorage.getItem('tapph_session');
      if (sessaoRaw) {
        const sessao = JSON.parse(sessaoRaw);
        sessao.empresaId = empresaId;
        sessao.unidadeId = sessao.role === 'admin' ? null : unidadeId; // admin = visão "proprietário" (todas as unidades)
        localStorage.setItem('tapph_session', JSON.stringify(sessao));
      }
    } catch (e) { console.error('[shared.js] Erro ao migrar sessão ativa:', e); }

    // 7) Remover chaves antigas — a partir daqui a única fonte de verdade é a namespaced
    ['colaboradores', 'agendamentos', 'agendamentos_admin', 'crm_bloqueados', 'crm_edicoes']
      .forEach((k) => localStorage.removeItem(k));

    meta = { versaoSchema: 1, empresaPadraoId: empresaId, unidadePrincipalId: unidadeId, migradoEm: ts };
    salvarMeta(meta);
    return meta;
  }

  /* ------------------------------------------------------------------------
   * MIGRAÇÃO V2 — provisiona USUÁRIOS reais (Etapa 2 da Fase 2)
   * ------------------------------------------------------------------------
   * Roda uma única vez por empresa. Para cada empresa sem nenhum usuário
   * ainda cadastrado:
   *   - a sessão ativa (se houver e for 'admin') vira o Proprietário inicial
   *   - cada colaborador com e-mail vira uma conta "profissional"
   * Todos nascem com precisaDefinirSenha:true — nunca existiu uma senha real
   * antes desta etapa (o login anterior aceitava qualquer senha), então não
   * há nada de legítimo para migrar além do e-mail/identidade.
   * ------------------------------------------------------------------------ */
  function migrarV2SeNecessario(metaAtual) {
    if (metaAtual.versaoSchema >= 2) return metaAtual;
    const ts = agora();

    let sessaoAtual = null;
    try { sessaoAtual = JSON.parse(localStorage.getItem('tapph_session') || 'null'); } catch (e) {}

    const empresas = lerArrayBruto(`${PREFIXO}::empresas`);
    empresas.forEach((emp) => {
      const chaveUsuarios = chaveEmpresa(emp.id, 'usuarios');
      if (lerArrayBruto(chaveUsuarios).length > 0) return; // já tem usuários, não mexe

      const usuarios = [];

      if (sessaoAtual && sessaoAtual.empresaId === emp.id && sessaoAtual.role === 'admin' && sessaoAtual.email) {
        usuarios.push({
          id: idMeta(), empresaId: emp.id, unidadeId: null,
          nome: 'Proprietário(a)', email: sessaoAtual.email,
          senhaHash: null, salt: null, precisaDefinirSenha: true,
          role: 'proprietario', colaboradorId: null, ativo: true,
          criadoEm: ts, atualizadoEm: ts,
        });
      }

      const colabs = lerArrayBruto(chaveEmpresa(emp.id, 'colaboradores'));
      colabs.forEach((c) => {
        if (!c.email) return;
        if (usuarios.some((u) => u.email.toLowerCase() === c.email.toLowerCase())) return;
        usuarios.push({
          id: idMeta(), empresaId: emp.id, unidadeId: c.unidadeId || null,
          nome: c.nome, email: c.email,
          senhaHash: null, salt: null, precisaDefinirSenha: true,
          role: 'profissional', colaboradorId: c.id, ativo: true,
          criadoEm: ts, atualizadoEm: ts,
        });
      });

      salvarArrayBruto(chaveUsuarios, usuarios);
    });

    // Sessão antiga (baseada só em role 'admin'/'colab', sem usuarioId) não é
    // mais válida como "sessão autenticada de verdade" — força novo login,
    // que agora vai exigir senha real (ou o passo de defini-la, no caso das
    // contas recém-provisionadas acima).
    try { localStorage.removeItem('tapph_session'); } catch (e) {}

    metaAtual.versaoSchema = 2;
    metaAtual.migradoV2Em = ts;
    salvarMeta(metaAtual);
    return metaAtual;
  }

  const _meta = migrarV2SeNecessario(migrarSeNecessario());

  /* ------------------------------------------------------------------------
   * CONTEXTO DE TENANT ATIVO
   * ------------------------------------------------------------------------ */
  const SESSAO_DURACAO_MS = 12 * 60 * 60 * 1000; // 12 horas

  function getSessaoAtiva() {
    try {
      const raw = localStorage.getItem('tapph_session');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  // Etapa 2: sessão passa a expirar. Se expirada, é removida e tratada como
  // ausente — todas as telas protegidas devem usar ESTA função (e não mais
  // DB.get('tapph_session') diretamente) para checar se há acesso válido.
  function getSessaoValida() {
    const sessao = getSessaoAtiva();
    if (!sessao) return null;
    if (sessao.expiraEm && Date.now() > sessao.expiraEm) {
      try { localStorage.removeItem('tapph_session'); } catch (e) {}
      return null;
    }
    // Usuário excluído: a conta não existe mais NA EMPRESA DA SESSÃO → sessão inválida.
    // (Só a existência é checada; usuário apenas desativado mantém o comportamento anterior.)
    if (sessao.usuarioId != null && !getUsuarios(sessao.empresaId).some((u) => u.id === sessao.usuarioId)) {
      try { localStorage.removeItem('tapph_session'); } catch (e) {}
      return null;
    }
    return sessao;
  }

  function getEmpresaAtivaId() {
    const sessao = getSessaoValida();
    return (sessao && sessao.empresaId) || _meta.empresaPadraoId;
  }

  // null = "todas as unidades" (visão de Proprietário). Um id fixo = escopo
  // travado naquela unidade (Gerente/Profissional). Restrição visível nas
  // telas fica para a Etapa 4 — aqui só o dado correto já fica disponível.
  function getUnidadeAtivaId() {
    const sessao = getSessaoValida();
    if (!sessao) return _meta.unidadePrincipalId;
    return sessao.unidadeId != null ? sessao.unidadeId : null;
  }

  function getUnidades() {
    return lerArrayBruto(chaveEmpresa(getEmpresaAtivaId(), 'unidades'));
  }

  function getEmpresaAtiva() {
    return lerArrayBruto(`${PREFIXO}::empresas`).find((e) => e.id === getEmpresaAtivaId()) || null;
  }

  function getUnidadePrincipal() {
    return getUnidades().find((u) => u.principal) || getUnidades()[0] || null;
  }

  /* ------------------------------------------------------------------------
   * UNIDADE EM VISUALIZAÇÃO (Etapa 4 da Fase 2)
   * ------------------------------------------------------------------------
   * Diferente de getUnidadeAtivaId() (escopo de PERMISSÃO, fixo por papel):
   * isto é estado de UI — "qual unidade o Proprietário está olhando agora".
   * Gerente/Profissional não escolhem nada: sempre veem a própria unidade,
   * travada pela sessão. Só o Proprietário (unidadeId de sessão == null)
   * pode alternar entre uma unidade específica e "Todas as unidades" (null).
   * ------------------------------------------------------------------------ */
  const VISAO_KEY = 'taph_visao_unidade';

  function getUnidadeVisualizacaoId() {
    const sessao = getSessaoValida();
    if (!sessao) return _meta.unidadePrincipalId;
    if (sessao.unidadeId != null) return sessao.unidadeId; // Gerente/Profissional: sem escolha
    try {
      const visao = JSON.parse(localStorage.getItem(VISAO_KEY) || 'null');
      if (visao && visao.empresaId === sessao.empresaId) {
        // Se a unidade em visualização foi excluída (ex.: em outra aba), volta a "todas" —
        // senão todas as telas ficariam filtrando por uma unidade que não existe mais.
        if (visao.unidadeId != null && !getUnidades().some((u) => u.id === visao.unidadeId)) return null;
        return visao.unidadeId; // pode ser null = "todas"
      }
    } catch (e) {}
    return null; // Proprietário, padrão = todas as unidades
  }

  function setUnidadeVisualizacao(unidadeId) {
    const sessao = getSessaoValida();
    if (!sessao || sessao.unidadeId != null) return false; // só Proprietário escolhe
    localStorage.setItem(VISAO_KEY, JSON.stringify({ empresaId: sessao.empresaId, unidadeId }));
    return true;
  }

  // Cria uma nova unidade. Só Proprietário pode (expandir a rede é decisão
  // de dono, não de gerência de uma unidade específica).
  function criarUnidade({ usuarioCriador, nome, endereco, whatsapp, horarioFuncionamento }) {
    if (!usuarioCriador || usuarioCriador.role !== 'proprietario') {
      throw new Error('Apenas o Proprietário pode criar novas unidades.');
    }
    if (!nome || !nome.trim()) throw new Error('Informe o nome da unidade.');
    const empresaId = usuarioCriador.empresaId;
    const ts = agora();
    const unidades = lerArrayBruto(chaveEmpresa(empresaId, 'unidades'));
    const nova = {
      id: idMeta(), empresaId,
      nome: nome.trim(),
      slug: gerarSlugUnico(nome, unidades.map((u) => u.slug)),
      principal: unidades.length === 0, // defensivo — na prática sempre já existe a principal
      grupoId: null,
      endereco: endereco || '', whatsapp: whatsapp || '',
      horarioFuncionamento: horarioFuncionamento || { abertura: 8, fechamento: 19, intervaloMinutos: 30, fechadoDomingo: true },
      categoriasServico: (getUnidadePrincipal() || {}).categoriasServico || {},
      criadoEm: ts, atualizadoEm: ts,
    };
    unidades.push(nova);
    salvarArrayBruto(chaveEmpresa(empresaId, 'unidades'), unidades);
    return nova;
  }

  function editarUnidade({ usuarioExecutor, unidadeId, dados }) {
    if (!usuarioExecutor || usuarioExecutor.role !== 'proprietario') {
      throw new Error('Apenas o Proprietário pode editar unidades.');
    }
    const empresaId = usuarioExecutor.empresaId;
    const unidades = lerArrayBruto(chaveEmpresa(empresaId, 'unidades'));
    const idx = unidades.findIndex((u) => u.id === unidadeId);
    if (idx < 0) throw new Error('Unidade não encontrada.');
    unidades[idx] = { ...unidades[idx], ...dados, id: unidadeId, empresaId, atualizadoEm: agora() };
    salvarArrayBruto(chaveEmpresa(empresaId, 'unidades'), unidades);
    return unidades[idx];
  }

  // Conta os vínculos que impedem excluir uma unidade. Lê direto das chaves da
  // empresa do EXECUTOR (nunca da "empresa ativa"), para não misturar tenants.
  function contarVinculosUnidade(empresaId, unidadeId) {
    const colabs = lerArrayBruto(chaveEmpresa(empresaId, 'colaboradores'));
    const agCliente = lerArrayBruto(chaveEmpresa(empresaId, 'agendamentos')).filter((a) => {
      if (a.unidadeId != null) return a.unidadeId === unidadeId;
      const c = colabs.find((x) => String(x.id) === String(a.profissionalId)) ||
                colabs.find((x) => a.profissionalNome && x.nome === a.profissionalNome);
      return !!c && c.unidadeId === unidadeId; // mesma regra de traduzirAgendamentoCliente
    });
    const doUnidade = (lista) => lista.filter((x) => x && x.unidadeId === unidadeId).length;
    return {
      colaboradores: doUnidade(colabs),
      usuarios: doUnidade(lerArrayBruto(chaveEmpresa(empresaId, 'usuarios'))),
      agendamentos: agCliente.length + doUnidade(lerArrayBruto(chaveEmpresa(empresaId, 'agendamentos_admin'))),
      avaliacoes: doUnidade(lerArrayBruto(chaveEmpresa(empresaId, 'avaliacoes'))),
    };
  }

  // Exclusão segura de unidade: só Proprietário, só da própria empresa, nunca a
  // principal, e NUNCA em cascata — qualquer dado vinculado bloqueia a exclusão.
  function excluirUnidade({ usuarioExecutor, unidadeId }) {
    if (!usuarioExecutor || usuarioExecutor.role !== 'proprietario') {
      throw new Error('Apenas o Proprietário pode excluir unidades.');
    }
    const empresaId = usuarioExecutor.empresaId;
    const unidades = lerArrayBruto(chaveEmpresa(empresaId, 'unidades'));
    const unidade = unidades.find((u) => u.id === unidadeId);
    if (!unidade || unidade.empresaId !== empresaId) throw new Error('Unidade não encontrada.');
    if (unidade.principal) throw new Error('Não é possível excluir a unidade principal da empresa.');
    const v = contarVinculosUnidade(empresaId, unidadeId);
    if (v.colaboradores || v.usuarios || v.agendamentos || v.avaliacoes) {
      throw new Error('Não é possível excluir esta unidade porque existem dados vinculados a ela. Remova ou transfira os vínculos antes de excluir.');
    }
    salvarArrayBruto(chaveEmpresa(empresaId, 'unidades'), unidades.filter((u) => u.id !== unidadeId));
    try { // se era a unidade em visualização, limpa o ponteiro
      const visao = JSON.parse(localStorage.getItem(VISAO_KEY) || 'null');
      if (visao && visao.empresaId === empresaId && visao.unidadeId === unidadeId) localStorage.removeItem(VISAO_KEY);
    } catch (e) {}
    return unidade;
  }

  // Gate de permissão centralizado. Ainda permissivo na prática (as telas não
  // restringem visualmente por papel/unidade — isso é Etapa 4), mas os papéis
  // já são reais (usuarios.role) a partir desta etapa. Trocar por RBAC
  // completo no futuro é uma mudança dentro desta função, não uma caça a
  // "if" espalhados pelas telas.
  function pode(usuario, acao, contexto) {
    return true; // placeholder de comportamento — estrutura já é real
  }

  function chaveEmpresaAtiva(entidade) {
    return chaveEmpresa(getEmpresaAtivaId(), entidade);
  }

  /* ==========================================================================
     AUTENTICAÇÃO REAL — USUÁRIOS, SENHAS E SESSÃO (Etapa 2 da Fase 2)
     --------------------------------------------------------------------------
     Entidade "usuarios" (por empresa): { id, empresaId, unidadeId, nome,
     email, senhaHash, salt, precisaDefinirSenha, role: 'proprietario' |
     'gerente' | 'profissional', colaboradorId, ativo, criadoEm, atualizadoEm }

     Hash de senha via PBKDF2 (Web Crypto / SubtleCrypto), 100.000 iterações,
     SHA-256, salt aleatório de 16 bytes por usuário. É um esforço honesto de
     "melhor possível sem backend" — client-side puro nunca é segurança de
     servidor (quem tem acesso ao dispositivo pode ler localStorage). A
     migração para verificação server-side é conteúdo da Etapa 9.

     IMPORTANTE (decisão de segurança desta etapa): não existe cadastro
     público em login.html. Criar um novo usuário SEMPRE exige uma sessão de
     Proprietário/Gerente já autenticada (Tenant.criarUsuario faz essa
     checagem). Autoatendimento de "criar uma empresa nova" fica para a
     Etapa 3 (onboarding) — propositalmente. Login público só AUTENTICA
     contra usuários que já existem.
     ========================================================================== */

  function bytesToHex(bytes) {
    return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function hexToBytes(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }
  function gerarSalt() {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return bytesToHex(arr);
  }
  async function derivarHash(senha, saltHex) {
    const enc = new TextEncoder();
    const material = await crypto.subtle.importKey('raw', enc.encode(senha), { name: 'PBKDF2' }, false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations: 100000, hash: 'SHA-256' },
      material, 256
    );
    return bytesToHex(new Uint8Array(bits));
  }
  async function verificarSenha(senha, hashArmazenado, saltHex) {
    if (!hashArmazenado || !saltHex) return false;
    const hashCalculado = await derivarHash(senha, saltHex);
    return hashCalculado === hashArmazenado;
  }

  function getUsuarios(empresaId) {
    return lerArrayBruto(chaveEmpresa(empresaId || getEmpresaAtivaId(), 'usuarios'));
  }
  function salvarUsuarios(lista, empresaId) {
    salvarArrayBruto(chaveEmpresa(empresaId || getEmpresaAtivaId(), 'usuarios'), lista);
  }
  function getUsuarioPorEmail(email, empresaId) {
    const alvo = (email || '').trim().toLowerCase();
    return getUsuarios(empresaId).find((u) => (u.email || '').toLowerCase() === alvo) || null;
  }
  // Nunca devolve senhaHash/salt para fora desta camada.
  function sanitizarUsuario(u) {
    if (!u) return null;
    const { senhaHash, salt, ...resto } = u;
    return resto;
  }

  // Cria um novo usuário. Exige quem está criando (usuarioCriador) e falha se
  // essa pessoa não for proprietario/gerente — não existe cadastro anônimo.
  async function criarUsuario({ usuarioCriador, nome, email, senha, role, unidadeId, colaboradorId }) {
    if (!usuarioCriador || !['proprietario', 'gerente'].includes(usuarioCriador.role)) {
      throw new Error('Apenas Proprietário ou Gerente podem cadastrar novos usuários.');
    }
    const empresaId = usuarioCriador.empresaId;
    if (getUsuarioPorEmail(email, empresaId)) {
      throw new Error('Já existe um usuário com este e-mail nesta empresa.');
    }
    const ts = agora();
    const salt = gerarSalt();
    const novo = {
      id: idMeta(),
      empresaId,
      unidadeId: role === 'proprietario' ? null : (unidadeId != null ? unidadeId : (getUnidadePrincipal() || {}).id),
      nome, email,
      senhaHash: senha ? await derivarHash(senha, salt) : null,
      salt,
      precisaDefinirSenha: !senha,
      role, // 'proprietario' | 'gerente' | 'profissional'
      colaboradorId: colaboradorId || null,
      ativo: true,
      criadoEm: ts, atualizadoEm: ts,
    };
    const lista = getUsuarios(empresaId);
    lista.push(novo);
    salvarUsuarios(lista, empresaId);
    return sanitizarUsuario(novo);
  }

  // Primeiro acesso (ou reset): define/troca a senha de um usuário existente.
  async function definirSenha(usuarioId, novaSenha, empresaId) {
    const eid = empresaId || getEmpresaAtivaId();
    const lista = getUsuarios(eid);
    const idx = lista.findIndex((u) => u.id === usuarioId);
    if (idx < 0) throw new Error('Usuário não encontrado.');
    const salt = gerarSalt();
    lista[idx] = {
      ...lista[idx],
      salt,
      senhaHash: await derivarHash(novaSenha, salt),
      precisaDefinirSenha: false,
      atualizadoEm: agora(),
    };
    salvarUsuarios(lista, eid);
    return sanitizarUsuario(lista[idx]);
  }

  // Autentica e-mail+senha. Procura em TODAS as empresas (hoje só existe a
  // padrão; buscar por todas já deixa pronto para quando houver mais de uma
  // — Etapa 3). Retorna { ok, motivo?, usuario?, precisaDefinirSenha? }.
  async function autenticar(email, senha) {
    const empresas = lerArrayBruto(`${PREFIXO}::empresas`);
    for (const emp of empresas) {
      const usuario = getUsuarioPorEmail(email, emp.id);
      if (!usuario) continue;
      if (!usuario.ativo) return { ok: false, motivo: 'inativo' };
      if (usuario.precisaDefinirSenha) return { ok: false, motivo: 'precisa_definir_senha', usuario: sanitizarUsuario(usuario) };
      const senhaOk = await verificarSenha(senha, usuario.senhaHash, usuario.salt);
      if (!senhaOk) return { ok: false, motivo: 'credenciais_invalidas' };
      return { ok: true, usuario: sanitizarUsuario(usuario) };
    }
    return { ok: false, motivo: 'credenciais_invalidas' }; // mesma mensagem de "senha errada" — não revela se o e-mail existe
  }

  // Cria a sessão (com expiração) a partir de um usuário já autenticado.
  // role real -> role de sessão já suportado pelas telas hoje ('admin'/'colab'):
  //   proprietario/gerente -> 'admin' (Etapa 4 restringe Gerente por unidade)
  //   profissional         -> 'colab'
  function iniciarSessao(usuario) {
    const sessao = {
      role: usuario.role === 'profissional' ? 'colab' : 'admin',
      usuarioId: usuario.id,
      email: usuario.email,
      nome: usuario.nome,
      perfil: usuario.role, // papel real: proprietario | gerente | profissional
      empresaId: usuario.empresaId,
      unidadeId: usuario.unidadeId,
      expiraEm: Date.now() + SESSAO_DURACAO_MS,
    };
    localStorage.setItem('tapph_session', JSON.stringify(sessao));
    return sessao;
  }

  // Lista usuários da empresa, sempre sanitizado (nunca expõe hash/salt) —
  // usado pela tela "Usuários" do admin (Etapa 2.1).
  // P1-2: Gerente é restrito à própria Unidade também na gestão de
  // Usuários — mesma semântica de escopo já usada em toda a modelagem de
  // usuário (o campo unidadeId, presente em sessão e em cada usuário desde
  // a Etapa 2). Proprietário (unidadeId de sessão sempre null) continua com
  // escopo de empresa inteira, sem nenhuma mudança de comportamento.
  function usuarioForaDoEscopo(usuarioExecutor, usuarioAlvo) {
    return usuarioExecutor.role !== 'proprietario' && usuarioAlvo.unidadeId !== usuarioExecutor.unidadeId;
  }

  // usuarioExecutor é opcional aqui por compatibilidade: quando omitido,
  // mantém o comportamento anterior (lista completa da empresa) — nenhum
  // chamador hoje depende disso, mas evita quebrar uso futuro que não
  // precise de escopo por unidade (ex.: relatórios internos).
  function listarUsuarios(empresaId, usuarioExecutor) {
    const lista = getUsuarios(empresaId).map(sanitizarUsuario);
    if (usuarioExecutor && usuarioExecutor.role !== 'proprietario') {
      return lista.filter((u) => u.unidadeId === usuarioExecutor.unidadeId);
    }
    return lista;
  }

  // Ativa/desativa o acesso de um usuário. Exige Proprietário/Gerente
  // executando a ação, e ninguém pode desativar a própria conta. Gerente
  // só pode agir sobre usuários da própria unidade (P1-2).
  async function alternarAtivoUsuario({ usuarioExecutor, usuarioId, ativo }) {
    if (!usuarioExecutor || !['proprietario', 'gerente'].includes(usuarioExecutor.role)) {
      throw new Error('Apenas Proprietário ou Gerente podem alterar o acesso de um usuário.');
    }
    if (usuarioExecutor.id === usuarioId) {
      throw new Error('Você não pode desativar o seu próprio acesso.');
    }
    const empresaId = usuarioExecutor.empresaId;
    const lista = getUsuarios(empresaId);
    const idx = lista.findIndex((u) => u.id === usuarioId);
    if (idx < 0) throw new Error('Usuário não encontrado.');
    if (usuarioForaDoEscopo(usuarioExecutor, lista[idx])) {
      throw new Error('Você só pode gerenciar usuários da sua própria unidade.');
    }
    lista[idx] = { ...lista[idx], ativo, atualizadoEm: agora() };
    salvarUsuarios(lista, empresaId);
    return sanitizarUsuario(lista[idx]);
  }

  // Edita nome e/ou papel de um usuário já existente. E-mail NÃO é editável
  // aqui de propósito — é a identidade de login (e precisa continuar batendo
  // com o e-mail do colaborador vinculado, no caso de Profissional); trocar
  // e-mail é uma operação mais delicada, deixada fora de escopo por ora.
  // Gerente só pode editar usuários da própria unidade (P1-2).
  function editarUsuario({ usuarioExecutor, usuarioId, nome, role, unidadeId }) {
    if (!usuarioExecutor || !['proprietario', 'gerente'].includes(usuarioExecutor.role)) {
      throw new Error('Apenas Proprietário ou Gerente podem editar um usuário.');
    }
    const empresaId = usuarioExecutor.empresaId;
    const lista = getUsuarios(empresaId);
    const idx = lista.findIndex((u) => u.id === usuarioId);
    if (idx < 0) throw new Error('Usuário não encontrado.');
    if (usuarioForaDoEscopo(usuarioExecutor, lista[idx])) {
      throw new Error('Você só pode gerenciar usuários da sua própria unidade.');
    }
    if (lista[idx].role === 'proprietario' && role && role !== 'proprietario') {
      throw new Error('O papel de Proprietário não pode ser alterado por aqui.');
    }
    const atual = lista[idx];
    lista[idx] = {
      ...atual,
      nome: nome != null ? nome : atual.nome,
      role: role || atual.role,
      unidadeId: role === 'proprietario' ? null : (unidadeId != null ? unidadeId : atual.unidadeId),
      atualizadoEm: agora(),
    };
    salvarUsuarios(lista, empresaId);
    return sanitizarUsuario(lista[idx]);
  }

  // Força a pessoa a criar uma senha nova no próximo login (não existe envio
  // de e-mail automático no sistema, então essa é a forma de "recuperar
  // senha": o Proprietário/Gerente reseta e avisa a pessoa por fora).
  function resetarSenhaUsuario({ usuarioExecutor, usuarioId }) {
    if (!usuarioExecutor || !['proprietario', 'gerente'].includes(usuarioExecutor.role)) {
      throw new Error('Apenas Proprietário ou Gerente podem redefinir uma senha.');
    }
    const empresaId = usuarioExecutor.empresaId;
    const lista = getUsuarios(empresaId);
    const idx = lista.findIndex((u) => u.id === usuarioId);
    if (idx < 0) throw new Error('Usuário não encontrado.');
    if (usuarioForaDoEscopo(usuarioExecutor, lista[idx])) {
      throw new Error('Você só pode gerenciar usuários da sua própria unidade.');
    }
    lista[idx] = { ...lista[idx], senhaHash: null, salt: null, precisaDefinirSenha: true, atualizadoEm: agora() };
    salvarUsuarios(lista, empresaId);
    return sanitizarUsuario(lista[idx]);
  }

  // Exclusão PERMANENTE da conta de acesso. Usuário é identidade de acesso;
  // colaborador é entidade operacional — excluir o usuário nunca toca em
  // colaboradores, clientes, agendamentos, avaliações ou unidades.
  // (Desativar, ao contrário, é reversível: ver alternarAtivoUsuario.)
  function excluirUsuario({ usuarioExecutor, usuarioId }) {
    if (!usuarioExecutor || !['proprietario', 'gerente'].includes(usuarioExecutor.role)) {
      throw new Error('Apenas Proprietário ou Gerente podem excluir um usuário.');
    }
    if (usuarioExecutor.id === usuarioId) {
      throw new Error('Você não pode excluir o seu próprio acesso.');
    }
    const empresaId = usuarioExecutor.empresaId;
    const lista = getUsuarios(empresaId);
    const alvo = lista.find((u) => u.id === usuarioId);
    if (!alvo) throw new Error('Usuário não encontrado.');
    if (usuarioForaDoEscopo(usuarioExecutor, alvo)) {
      throw new Error('Você só pode gerenciar usuários da sua própria unidade.');
    }
    if (alvo.role === 'proprietario' && lista.filter((u) => u.role === 'proprietario').length <= 1) {
      throw new Error('Não é possível excluir o último Proprietário da empresa.');
    }
    salvarUsuarios(lista.filter((u) => u.id !== usuarioId), empresaId);
    return sanitizarUsuario(alvo);
  }

  /* ==========================================================================
     ONBOARDING — CRIAÇÃO DE EMPRESA + UNIDADE PRINCIPAL (Etapa 3 da Fase 2)
     --------------------------------------------------------------------------
     Auto-serviço real: qualquer visitante pode criar uma empresa NOVA (e só
     uma empresa nova — nunca entra na empresa de outra pessoa). Diferente da
     Etapa 2, aqui não há checagem de "quem está criando", porque o próprio
     ato de criar uma empresa é o que dá origem ao primeiro usuário dela.

     E-mail precisa ser único GLOBALMENTE (entre todas as empresas), porque
     Tenant.autenticar busca por e-mail em todas as empresas e para no
     primeiro que encontrar — duas contas com o mesmo e-mail em empresas
     diferentes deixariam uma delas inacessível silenciosamente.
     ========================================================================== */

  function normalizarSlug(texto) {
    return String(texto || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // remove acentos
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'salao';
  }

  function gerarSlugUnico(base, slugsExistentes) {
    const raiz = normalizarSlug(base);
    if (!slugsExistentes.includes(raiz)) return raiz;
    let n = 2;
    while (slugsExistentes.includes(`${raiz}-${n}`)) n++;
    return `${raiz}-${n}`;
  }

  function emailJaExisteGlobalmente(email) {
    const alvo = (email || '').trim().toLowerCase();
    const empresas = lerArrayBruto(`${PREFIXO}::empresas`);
    return empresas.some((emp) => getUsuarios(emp.id).some((u) => (u.email || '').toLowerCase() === alvo));
  }

  // Cria Empresa + Unidade Principal + usuário Proprietário, tudo de uma vez.
  // Não altera a sessão ativa — quem chama decide quando logar (login.html
  // faz Tenant.iniciarSessao(usuario) logo em seguida, deliberadamente em
  // dois passos, para poder mostrar o link de agendamento antes de navegar).
  async function criarEmpresaComProprietario({ nomeEmpresa, nomeProprietario, email, senha }) {
    nomeEmpresa = (nomeEmpresa || '').trim();
    nomeProprietario = (nomeProprietario || '').trim();
    email = (email || '').trim();
    if (!nomeEmpresa || !nomeProprietario || !email || !senha) {
      throw new Error('Preencha todos os campos.');
    }
    if (senha.length < 6) {
      throw new Error('A senha precisa ter pelo menos 6 caracteres.');
    }
    if (emailJaExisteGlobalmente(email)) {
      throw new Error('Já existe uma conta com este e-mail. Faça login ou use outro e-mail.');
    }

    const ts = agora();
    const empresas = lerArrayBruto(`${PREFIXO}::empresas`);
    const slug = gerarSlugUnico(nomeEmpresa, empresas.map((e) => e.slug));
    const empresaId = idMeta();
    const unidadeId = idMeta();

    empresas.push({ id: empresaId, nome: nomeEmpresa, slug, criadoEm: ts, atualizadoEm: ts });
    salvarArrayBruto(`${PREFIXO}::empresas`, empresas);

    const unidade = {
      id: unidadeId, empresaId,
      nome: 'Unidade Principal', slug: 'principal', principal: true, grupoId: null,
      endereco: '', whatsapp: '',
      horarioFuncionamento: { abertura: 8, fechamento: 19, intervaloMinutos: 30, fechadoDomingo: true },
      categoriasServico: {
        'CABELO': '✂️', 'MANICURE & PEDICURE': '💅', 'ESTÉTICA FACIAL': '🌸',
        'ESTÉTICA CORPORAL': '🧖', 'RELAXAMENTO & BEM-ESTAR': '🧘', 'BARBEARIA': '🪒'
      },
      criadoEm: ts, atualizadoEm: ts,
    };
    salvarArrayBruto(chaveEmpresa(empresaId, 'unidades'), [unidade]);

    const salt = gerarSalt();
    const proprietario = {
      id: idMeta(), empresaId, unidadeId: null,
      nome: nomeProprietario, email,
      senhaHash: await derivarHash(senha, salt), salt, precisaDefinirSenha: false,
      role: 'proprietario', colaboradorId: null, ativo: true,
      criadoEm: ts, atualizadoEm: ts,
    };
    salvarArrayBruto(chaveEmpresa(empresaId, 'usuarios'), [proprietario]);

    // Demais coleções nascem vazias, já na chave namespaced certa — nada de
    // "primeira leitura cria a chave", evita qualquer ambiguidade depois.
    ['colaboradores', 'agendamentos', 'agendamentos_admin'].forEach((entidade) => {
      salvarArrayBruto(chaveEmpresa(empresaId, entidade), []);
    });

    return { empresa: { id: empresaId, nome: nomeEmpresa, slug }, unidade, usuario: sanitizarUsuario(proprietario) };
  }

  /* ==========================================================================
     BACKUP, EXPORTAÇÃO E RESTAURAÇÃO (Etapa 6 da Fase 2)
     --------------------------------------------------------------------------
     Exporta TODOS os dados de uma empresa (ou, opcionalmente, só de uma
     unidade) como um objeto JSON. O arquivo inclui usuarios com senhaHash/
     salt DE PROPÓSITO — sem isso, restaurar em outro dispositivo deixaria
     ninguém conseguir logar. É o mesmo nível de exposição que já existe no
     localStorage do navegador; a UI precisa deixar claro que é um arquivo
     sensível.

     Restaurar tem duas regras (ver Tenant.restaurarBackup):
       - empresa AINDA NÃO existe neste dispositivo -> importa direto, sem
         exigir sessão (é o caso de uso principal: "troquei de aparelho").
       - empresa JÁ existe neste dispositivo -> só sobrescreve se quem pediu
         está autenticado como Proprietário DAQUELA MESMA empresa.
     ========================================================================== */

  /**
   * Mescla uma coleção existente com os dados vindos de um backup, decidindo
   * entre SUBSTITUIÇÃO TOTAL (backup de empresa inteira) e MESCLAGEM POR
   * ESCOPO (backup de uma única unidade) — correção do P0-1 (restauração
   * parcial destrutiva) e reaproveitada pelo P0-2 (avaliações).
   *
   * Quando unidadeIdAlvo é null, o backup é de empresa inteira: mantém o
   * comportamento histórico de substituição total (já correto hoje, porque
   * o backup já contém todos os registros de todas as unidades).
   *
   * Quando unidadeIdAlvo não é null (backup de uma unidade específica):
   * preserva da lista existente tudo que NÃO pertence àquela unidade, e
   * substitui apenas os registros daquela unidade pelos vindos do backup.
   * Isso é o que impede que restaurar o backup de uma unidade apague os
   * dados das demais unidades da empresa.
   *
   * @param {Array} existente - lista atual (bruta) já persistida para a empresa
   * @param {Array} doBackup - lista vinda do arquivo de backup
   * @param {number|null} unidadeIdAlvo - unidade do backup (null = empresa inteira)
   * @param {string} chaveEscopo - campo usado para decidir o que preservar:
   *   'unidadeId' para colaboradores/agendamentos/agendamentos_admin/avaliacoes,
   *   'id' para a própria coleção de unidades
   * @returns {Array} lista final a persistir
   */
  function mesclarPorUnidade(existente, doBackup, unidadeIdAlvo, chaveEscopo) {
    const listaBackup = Array.isArray(doBackup) ? doBackup : [];
    if (unidadeIdAlvo == null) return listaBackup; // backup de empresa inteira: substituição total
    const listaExistente = Array.isArray(existente) ? existente : [];
    const preservado = listaExistente.filter((item) => item && item[chaveEscopo] !== unidadeIdAlvo);
    return [...preservado, ...listaBackup];
  }

  function montarBackup({ usuarioExecutor, unidadeId }) {
    if (!usuarioExecutor || !['proprietario', 'gerente'].includes(usuarioExecutor.role)) {
      throw new Error('Apenas Proprietário ou Gerente podem exportar um backup.');
    }
    const empresaId = usuarioExecutor.empresaId;
    const empresa = lerArrayBruto(`${PREFIXO}::empresas`).find((e) => e.id === empresaId);
    if (!empresa) throw new Error('Empresa não encontrada.');

    const todasUnidades = lerArrayBruto(chaveEmpresa(empresaId, 'unidades'));
    const unidades = unidadeId ? todasUnidades.filter((u) => u.id === unidadeId) : todasUnidades;
    const filtrarPorUnidade = (lista) => unidadeId ? lista.filter((x) => x.unidadeId === unidadeId) : lista;

    let crmEdicoes = {};
    try { crmEdicoes = JSON.parse(localStorage.getItem(chaveEmpresa(empresaId, 'crm_edicoes')) || '{}'); } catch (e) {}

    return {
      tipo: 'tapph-backup',
      schemaVersao: _meta.versaoSchema,
      geradoEm: agora(),
      escopo: unidadeId ? 'unidade' : 'empresa',
      empresa,
      unidades,
      usuarios: getUsuarios(empresaId), // inclui hash/salt — necessário pro login funcionar após restaurar
      colaboradores: filtrarPorUnidade(getColabsBruto()),
      agendamentos: filtrarPorUnidade(lerAgClienteBruto()),
      agendamentos_admin: filtrarPorUnidade(lerAgAdminBruto()),
      // P0-2: avaliações entram no backup pelo mesmo padrão de filtro por
      // unidade já usado acima para colaboradores/agendamentos. Backups
      // gerados antes desta correção simplesmente não têm este campo —
      // restaurarBackup trata essa ausência como "nada a restaurar".
      avaliacoes: filtrarPorUnidade(getAvaliacoesBruto()),
      crm_bloqueados: lerArrayBruto(chaveEmpresa(empresaId, 'crm_bloqueados')),
      crm_edicoes: crmEdicoes,
    };
  }

  function restaurarBackup({ usuarioExecutor, backup, sobrescrever }) {
    if (!backup || backup.tipo !== 'tapph-backup' || !backup.empresa || !backup.empresa.id) {
      throw new Error('Arquivo inválido — isso não parece ser um backup do TAPPH.');
    }
    const empresaId = backup.empresa.id;
    const empresasAtuais = lerArrayBruto(`${PREFIXO}::empresas`);
    const existente = empresasAtuais.find((e) => e.id === empresaId);

    if (existente) {
      if (!sobrescrever) {
        return { precisaConfirmarSobrescrita: true, empresaNome: existente.nome };
      }
      if (!usuarioExecutor || usuarioExecutor.role !== 'proprietario' || usuarioExecutor.empresaId !== empresaId) {
        throw new Error('Só o Proprietário desta empresa, autenticado, pode sobrescrever os dados dela.');
      }
      const idx = empresasAtuais.findIndex((e) => e.id === empresaId);
      empresasAtuais[idx] = { ...empresasAtuais[idx], ...backup.empresa };
    } else {
      empresasAtuais.push(backup.empresa);
    }
    salvarArrayBruto(`${PREFIXO}::empresas`, empresasAtuais);

    // P0-1: qual unidade este backup representa, quando for um backup
    // PARCIAL (escopo:'unidade'). montarBackup sempre grava, nesse caso,
    // exatamente 1 registro em backup.unidades — usamos o id dele para
    // saber o que preservar/substituir nas coleções abaixo. Backup de
    // empresa inteira (qualquer outro valor de escopo) mantém unidadeIdAlvo
    // null, e mesclarPorUnidade() já trata null como substituição total —
    // o comportamento histórico e correto para esse caso.
    const unidadeIdAlvoRestauracao = (backup.escopo === 'unidade' && Array.isArray(backup.unidades) && backup.unidades.length >= 1)
      ? backup.unidades[0].id
      : null;

    if (backup.unidades) {
      const unidadesExistentes = lerArrayBruto(chaveEmpresa(empresaId, 'unidades'));
      salvarArrayBruto(chaveEmpresa(empresaId, 'unidades'), mesclarPorUnidade(unidadesExistentes, backup.unidades, unidadeIdAlvoRestauracao, 'id'));
    }
    if (backup.usuarios) salvarArrayBruto(chaveEmpresa(empresaId, 'usuarios'), backup.usuarios);
    if (backup.colaboradores) {
      const colaboradoresExistentes = lerArrayBruto(chaveEmpresa(empresaId, 'colaboradores'));
      salvarArrayBruto(chaveEmpresa(empresaId, 'colaboradores'), mesclarPorUnidade(colaboradoresExistentes, backup.colaboradores, unidadeIdAlvoRestauracao, 'unidadeId'));
    }
    if (backup.agendamentos) {
      const agendamentosExistentes = lerArrayBruto(chaveEmpresa(empresaId, 'agendamentos'));
      salvarArrayBruto(chaveEmpresa(empresaId, 'agendamentos'), mesclarPorUnidade(agendamentosExistentes, backup.agendamentos, unidadeIdAlvoRestauracao, 'unidadeId'));
    }
    if (backup.agendamentos_admin) {
      const agendamentosAdminExistentes = lerArrayBruto(chaveEmpresa(empresaId, 'agendamentos_admin'));
      salvarArrayBruto(chaveEmpresa(empresaId, 'agendamentos_admin'), mesclarPorUnidade(agendamentosAdminExistentes, backup.agendamentos_admin, unidadeIdAlvoRestauracao, 'unidadeId'));
    }
    // P0-2: avaliações restauradas com a mesma lógica de mesclagem por
    // unidade. Backups antigos (sem este campo) caem no "if" como falso e
    // simplesmente não mexem nas avaliações locais existentes — não é erro.
    if (backup.avaliacoes) {
      const avaliacoesExistentes = lerArrayBruto(chaveEmpresa(empresaId, 'avaliacoes'));
      salvarArrayBruto(chaveEmpresa(empresaId, 'avaliacoes'), mesclarPorUnidade(avaliacoesExistentes, backup.avaliacoes, unidadeIdAlvoRestauracao, 'unidadeId'));
    }
    if (backup.crm_bloqueados) salvarArrayBruto(chaveEmpresa(empresaId, 'crm_bloqueados'), backup.crm_bloqueados);
    if (backup.crm_edicoes) localStorage.setItem(chaveEmpresa(empresaId, 'crm_edicoes'), JSON.stringify(backup.crm_edicoes));

    return { ok: true, empresaId, empresaNome: backup.empresa.nome, escopoParcial: backup.escopo === 'unidade' };
  }

  window.Tenant = {
    getEmpresaAtivaId,
    getUnidadeAtivaId,
    getUnidades,
    getEmpresaAtiva,
    getUnidadePrincipal,
    getUnidadeVisualizacaoId,
    setUnidadeVisualizacao,
    criarUnidade,
    editarUnidade,
    excluirUnidade,
    excluirUsuario,
    montarBackup,
    restaurarBackup,
    pode,
    chaveEmpresa,      // (empresaId, entidade) — uso explícito, cross-empresa
    chaveEmpresaAtiva, // (entidade) — usa a empresa ativa da sessão atual
    getSessaoValida,
    getUsuarioPorEmail,
    criarUsuario,
    definirSenha,
    autenticar,
    iniciarSessao,
    listarUsuarios,
    alternarAtivoUsuario,
    editarUsuario,
    resetarSenhaUsuario,
    emailJaExisteGlobalmente,
    criarEmpresaComProprietario,
  };

  /* ====================== fim da camada multi-tenant ====================== */

  const KEY_COLABORADORES = () => chaveEmpresaAtiva('colaboradores');
  const KEY_AG_CLIENTE     = () => chaveEmpresaAtiva('agendamentos');        // gerado pelo portal do cliente
  const KEY_AG_ADMIN       = () => chaveEmpresaAtiva('agendamentos_admin'); // criado/editado dentro do admin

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

  // Versão SEM filtro de unidade — uso interno (tradução de agendamentos,
  // mutação de registros). A UI nunca deve chamar esta função diretamente;
  // use getColabs(), que já respeita a unidade em visualização (Etapa 4).
  function getColabsBruto() {
    try {
      const raw = localStorage.getItem(KEY_COLABORADORES());
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error('[shared.js] Erro ao ler colaboradores:', e);
      return [];
    }
  }

  // Versão pública, filtrada pela unidade em visualização (Etapa 4): quando
  // o Proprietário está olhando "Todas as unidades", devolve tudo; quando
  // está numa unidade específica (ou é Gerente/Profissional, travado na
  // própria unidade), devolve só os colaboradores daquela unidade.
  function getColabs() {
    const lista = getColabsBruto();
    const visao = getUnidadeVisualizacaoId();
    return visao != null ? lista.filter((c) => c.unidadeId === visao) : lista;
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
      localStorage.setItem(KEY_COLABORADORES(), JSON.stringify(lista));
      return true;
    } catch (e) {
      console.error('[shared.js] Erro ao salvar colaboradores:', e);
      return false;
    }
  }

  // Cria ou atualiza um colaborador (usado pelo modal de colaborador do admin).
  // Carimba empresaId/unidadeId/timestamps automaticamente — colaboradores.html
  // não precisa saber nada sobre tenant, continua enviando o objeto como sempre.
  // IMPORTANTE: opera sobre a lista BRUTA (sem filtro de unidade) — se
  // usasse getColabs() filtrado, editar um colaborador de fora da unidade em
  // visualização seria tratado como "não encontrado" e criaria um duplicado.
  function salvarColab(colab) {
    const lista = getColabsBruto();
    const idx = lista.findIndex((c) => c.id === colab.id);
    const ts = agora();
    const unidadeVisao = getUnidadeVisualizacaoId();
    const unidadeFallback = unidadeVisao != null ? unidadeVisao : (getUnidadePrincipal() || {}).id;
    const enriquecido = {
      ...colab,
      empresaId: colab.empresaId || getEmpresaAtivaId(),
      unidadeId: colab.unidadeId != null ? colab.unidadeId : unidadeFallback,
      atualizadoEm: ts,
    };
    if (idx >= 0) {
      lista[idx] = { ...lista[idx], ...enriquecido };
    } else {
      lista.push({ criadoEm: ts, ...enriquecido });
    }
    salvarColabs(lista);
    return enriquecido;
  }

  // Exclui SOMENTE o cadastro do colaborador. Antes, "congela" nos agendamentos
  // dele os dados que hoje só se resolvem via cadastro (unidadeId e nome do
  // profissional) — sem isso, um agendamento do portal sem unidadeId próprio
  // perdia a unidade ao perder o colaborador e sumia das visões por unidade
  // (e, com ele, o cliente sumia do CRM). Nenhum agendamento é removido.
  function deletarColab(id) {
    const todos = getColabsBruto();
    const alvo = todos.find((c) => c.id === id);
    if (alvo) {
      let mudouCliente = false;
      const agCliente = lerAgClienteBruto().map((a) => {
        if (!a || resolverColaboradorId(a, todos) !== id) return a;
        const novo = { ...a };
        if (novo.unidadeId == null && alvo.unidadeId != null) { novo.unidadeId = alvo.unidadeId; mudouCliente = true; }
        if (!novo.profissionalNome && alvo.nome) { novo.profissionalNome = alvo.nome; mudouCliente = true; }
        return novo;
      });
      if (mudouCliente) localStorage.setItem(KEY_AG_CLIENTE(), JSON.stringify(agCliente));

      let mudouAdmin = false;
      const agAdmin = lerAgAdminBruto().map((a) => {
        if (!a || Number(a.colaboradorId) !== id) return a;
        const novo = { ...a };
        if (novo.unidadeId == null && alvo.unidadeId != null) { novo.unidadeId = alvo.unidadeId; mudouAdmin = true; }
        if (!novo.colaboradorNomeOriginal && alvo.nome) { novo.colaboradorNomeOriginal = alvo.nome; mudouAdmin = true; }
        return novo;
      });
      if (mudouAdmin) salvarAgAdminBruto(agAdmin);
    }
    salvarColabs(todos.filter((c) => c.id !== id));

    // Usuário e colaborador são entidades distintas: o usuário PERMANECE. Só a
    // referência que ficaria apontando para um colaborador inexistente é zerada
    // (mesmo estado de "sem colaborador vinculado" de Proprietário/Gerente).
    const empresaId = getEmpresaAtivaId();
    const usuarios = getUsuarios(empresaId);
    if (usuarios.some((u) => u.colaboradorId === id)) {
      salvarUsuarios(usuarios.map((u) => (u.colaboradorId === id ? { ...u, colaboradorId: null } : u)), empresaId);
    }
  }

  /* ---------------------------------------------------------------------- *
   * 2. AGENDAMENTOS — leitura das fontes brutas
   * ---------------------------------------------------------------------- */

  function lerAgClienteBruto() {
    try {
      const raw = localStorage.getItem(KEY_AG_CLIENTE());
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error('[shared.js] Erro ao ler agendamentos do cliente:', e);
      return [];
    }
  }

  function lerAgAdminBruto() {
    try {
      const raw = localStorage.getItem(KEY_AG_ADMIN());
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error('[shared.js] Erro ao ler agendamentos do admin:', e);
      return [];
    }
  }

  function salvarAgAdminBruto(lista) {
    try {
      localStorage.setItem(KEY_AG_ADMIN(), JSON.stringify(lista));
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
  function traduzirAgendamentoCliente(raw, colabs, unidadeUnicaId) {
    const colaboradorId = resolverColaboradorId(raw, colabs);
    const servicos = Array.isArray(raw.servicos) && raw.servicos.length
      ? raw.servicos
      : [{ nome: raw.servico || 'Serviço', valor: raw.valor || raw.total || 0 }];

    // agendamento.html ainda não é "unit-aware" (isso é Etapa 5) — a maioria
    // dos registros não traz unidadeId próprio. Resolve pela unidade do
    // colaborador escolhido, que é sempre a fonte de verdade mais confiável
    // (e já funciona certo mesmo numa empresa com mais de uma unidade).
    const colaborador = colabs.find((c) => c.id === colaboradorId);
    // Último recurso (registro legado cujo colaborador já não existe): se a empresa
    // tem uma única unidade, o registro só pode ser dela.
    const unidadeId = raw.unidadeId != null ? raw.unidadeId
      : (colaborador && colaborador.unidadeId != null ? colaborador.unidadeId : (unidadeUnicaId != null ? unidadeUnicaId : null));

    return servicos.map((s, idx) => ({
      id: idDerivadoCliente(raw, idx),
      clienteNome: raw.clienteNome || raw.cliente?.nome || 'Cliente não identificado',
      clienteWpp: raw.clienteWpp || raw.cliente?.whatsapp || '',
      clienteEmail: raw.clienteEmail || raw.cliente?.email || '',
      colaboradorId: colaboradorId,
      colaboradorNomeOriginal: raw.profissionalNome || null, // fallback de exibição
      unidadeId,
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
      unidadeId: raw.unidadeId != null ? raw.unidadeId : null, // salvarAgendamento() já carimba isso ao criar/editar
      colaboradorNomeOriginal: raw.colaboradorNomeOriginal || null, // preservado por deletarColab()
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
    // Tradução usa a lista BRUTA (sem filtro de unidade) — precisa achar o
    // nome do colaborador independentemente da unidade em visualização. O
    // filtro por unidade acontece só no final, sobre a lista já unificada.
    const colabs = getColabsBruto();
    const unidadesEmpresa = getUnidades();
    const unidadeUnicaId = unidadesEmpresa.length === 1 ? unidadesEmpresa[0].id : null;

    const doCliente = lerAgClienteBruto()
      .filter((a) => a && a.data && a.hora)
      .flatMap((a) => traduzirAgendamentoCliente(a, colabs, unidadeUnicaId));

    const doAdmin = lerAgAdminBruto()
      .filter((a) => a && a.data && a.hora)
      .map(normalizarAgendamentoAdmin);

    const unificado = [...doCliente, ...doAdmin];
    const visao = getUnidadeVisualizacaoId();
    return visao != null ? unificado.filter((a) => a.unidadeId === visao) : unificado;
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
      localStorage.setItem(KEY_AG_CLIENTE(), JSON.stringify(restante));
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
    const ts = agora();
    const unidadeAtiva = getUnidadeAtivaId();
    const unidadeFallback = unidadeAtiva != null ? unidadeAtiva : (getUnidadePrincipal() || {}).id;
    ag.empresaId = ag.empresaId || getEmpresaAtivaId();
    ag.unidadeId = ag.unidadeId != null ? ag.unidadeId : unidadeFallback;
    ag.atualizadoEm = ts;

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
    ag.criadoEm = ag.criadoEm || ts;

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
    confirmado: '#5A8A70',
    pendente: '#E5A020',
    concluido: '#8A7570',
    cancelado: '#B85A50',
    remarcado: '#3B82C4',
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
   * 3.5 MATRIZ DE COMPETÊNCIAS (FASE 3 — Evolução Pré-MVP)
   * ----------------------------------------------------------------------
   * Não existe (e esta função não cria) um catálogo global de serviços.
   * Cada colaborador já carrega seus próprios serviços em c.servicos =
   * [{nome, valor}], e é isso que agrupamos aqui — a mesma fonte de dados
   * que agendamento.html usa para montar sua grade de categorias (ver
   * MAPA_CATEGORIA_POR_SERVICO/state.servicos naquele arquivo). Não
   * importamos nada de agendamento.html (módulo congelado) nem duplicamos
   * seus dados; apenas replicamos aqui, para o admin, o mesmo tipo de
   * agrupamento por nome de serviço a partir de getColabs().
   *
   * ATUALIZAÇÃO (melhoria pós-entrega): a matriz agora combina três
   * dimensões independentes — COBERTURA (quantos profissionais atendem),
   * DEMANDA (quantos atendimentos concluídos o serviço teve no período) e
   * DEPENDÊNCIA OPERACIONAL (cruzamento das duas, só relevante quando há
   * apenas 1 profissional). Nenhuma das três é interpretada isoladamente
   * como "boa" ou "ruim" — ver classificarDependenciaServico() para o
   * único ponto onde as duas se combinam em um alerta.
   * ---------------------------------------------------------------------- */

  /**
   * Normaliza um nome de serviço para fins de AGRUPAMENTO/COMPARAÇÃO —
   * nunca para exibição. Trata espaços extras (início/fim e internos
   * duplicados) e diferenças de maiúsculas/minúsculas, para que
   * "Corte Masculino", "corte masculino" e "Corte  Masculino " sejam
   * tratados como o mesmo serviço na Matriz de Competências.
   * @param {string} nome
   * @returns {string} chave normalizada (minúscula, sem espaços redundantes)
   */
  function normalizarNomeServico(nome) {
    return String(nome || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  /**
   * Classifica a COBERTURA de um serviço pela quantidade de profissionais
   * habilitados. Limiares nomeados — fáceis de recalibrar sem tocar em quem
   * chama esta função. "Especializada" (1 profissional) não é, por si só,
   * um problema — é só um fato; o alerta de dependência vem de
   * classificarDependenciaServico(), que cruza isso com demanda.
   * @param {number} qtdProfissionais
   * @returns {'boa'|'compartilhada'|'especializada'}
   */
  const COBERTURA_BOA_MIN = 3;
  const COBERTURA_COMPARTILHADA_MIN = 2;
  function classificarCoberturaServico(qtdProfissionais) {
    if (qtdProfissionais >= COBERTURA_BOA_MIN) return 'boa';
    if (qtdProfissionais >= COBERTURA_COMPARTILHADA_MIN) return 'compartilhada';
    return 'especializada';
  }

  /**
   * Calcula a quantidade de ATENDIMENTOS CONCLUÍDOS de um serviço específico
   * dentro do período informado. É o dado bruto (contagem) usado tanto pela
   * coluna "Atendimentos" da Matriz de Competências quanto para classificar
   * a Demanda (ver classificarDemandaServico) — mesma fonte, sem duplicar
   * lógica entre os dois usos.
   *
   * Aceita o NOME do serviço como veio de colaboradores.servicos (não
   * precisa vir pré-normalizado) — a comparação com o nome de cada
   * agendamento é sempre feita via normalizarNomeServico() nos dois lados,
   * então "Corte Masculino", "corte masculino" etc. contam juntos.
   *
   * Já respeita multi-tenant porque recebe a lista de agendamentos já
   * filtrada (getAgendamentos() filtra por unidade em visualização) — esta
   * função não lê localStorage por conta própria, e é reaproveitável tal
   * como está pelo Dashboard (Fase 5), sem precisar duplicar esta regra lá.
   *
   * Preparada para receber um período específico no futuro (ex.: um
   * seletor de mês na tela) sem precisar mudar a assinatura de novo — por
   * ora, sempre usamos o mês atual como padrão.
   *
   * @param {string} nomeServico - nome do serviço (não precisa estar normalizado)
   * @param {Array} agendamentos - lista já filtrada por tenant (getAgendamentos())
   * @param {string} [periodo] - 'YYYY-MM'; padrão: mês atual
   * @returns {number} quantidade de atendimentos concluídos no período
   */
  function calcularAtendimentosServico(nomeServico, agendamentos, periodo) {
    const chave = normalizarNomeServico(nomeServico);
    const periodoAlvo = periodo || new Date().toISOString().slice(0, 7);
    return agendamentos.filter((a) =>
      a && a.status === 'concluido' &&
      a.data && a.data.slice(0, 7) === periodoAlvo &&
      normalizarNomeServico(a.servico) === chave
    ).length;
  }

  /**
   * Classifica a DEMANDA de um serviço pela quantidade de atendimentos
   * concluídos no período. Limiares nomeados, recalibráveis.
   * @param {number} qtdAtendimentos
   * @returns {'sem_demanda'|'baixa'|'moderada'|'alta'}
   */
  const DEMANDA_BAIXA_MAX = 4;    // 1–4 atendimentos = baixa demanda
  const DEMANDA_MODERADA_MAX = 9; // 5–9 = moderada; 10+ = alta
  function classificarDemandaServico(qtdAtendimentos) {
    if (qtdAtendimentos <= 0) return 'sem_demanda';
    if (qtdAtendimentos <= DEMANDA_BAIXA_MAX) return 'baixa';
    if (qtdAtendimentos <= DEMANDA_MODERADA_MAX) return 'moderada';
    return 'alta';
  }

  /**
   * Classifica a DEPENDÊNCIA OPERACIONAL de um serviço — o único ponto onde
   * cobertura e demanda se cruzam. Só existe alerta de dependência quando
   * há exatamente 1 profissional habilitado; com 2 ou mais, a operação está
   * sempre "controlada" independente do volume de demanda (a demanda pode
   * ser dividida entre pessoas).
   * @param {number} qtdProfissionais
   * @param {'sem_demanda'|'baixa'|'moderada'|'alta'} nivelDemanda
   * @returns {'baixa'|'moderada'|'alta'|'controlada'}
   */
  function classificarDependenciaServico(qtdProfissionais, nivelDemanda) {
    if (qtdProfissionais >= 2) return 'controlada';
    // exatamente 1 profissional — os limiares espelham 1:1 os de demanda,
    // porque é a MESMA demanda concentrada em uma única pessoa.
    if (nivelDemanda === 'moderada') return 'moderada';
    if (nivelDemanda === 'alta') return 'alta';
    return 'baixa'; // sem_demanda ou baixa
  }

  /**
   * Monta a Matriz de Competências: para cada serviço (agrupado pelo nome
   * normalizado) existente em getColabs(), calcula ATENDIMENTOS (volume no
   * período), COBERTURA (quem pode atender), DEMANDA (classificação do
   * volume) e DEPENDÊNCIA OPERACIONAL (cruzamento de cobertura e demanda).
   *
   * Já respeita multi-tenant automaticamente: usa getColabs() e
   * getAgendamentos(), que já filtram pela unidade em visualização
   * (Tenant) — nenhuma leitura direta de localStorage é feita aqui.
   *
   * Reaproveitável pelo Dashboard (Fase 5) sem duplicar lógica — chame
   * montarMatrizCompetencias() de lá também.
   *
   * @param {string} [periodo] - 'YYYY-MM'; padrão: mês atual. Repassado
   *   para calcularAtendimentosServico() — estrutura pronta para um futuro
   *   seletor de período sem precisar alterar esta função de novo.
   * @returns {Array<{
   *   nomeExibicao: string,
   *   chave: string,
   *   qtdProfissionais: number,
   *   profissionais: Array<{id:number, nome:string}>,
   *   cobertura: 'boa'|'compartilhada'|'especializada',
   *   qtdAtendimentos: number,
   *   demanda: 'sem_demanda'|'baixa'|'moderada'|'alta',
   *   dependencia: 'baixa'|'moderada'|'alta'|'controlada'
   * }>}
   */
  function montarMatrizCompetencias(periodo) {
    const colabs = getColabs();
    const agendamentos = getAgendamentos();
    const mapa = new Map(); // chave normalizada -> {nomeExibicao, profissionais:[]}

    colabs.forEach((c) => {
      (c.servicos || []).forEach((s) => {
        const nomeOriginal = (s && s.nome) ? String(s.nome).trim() : '';
        if (!nomeOriginal) return;
        const chave = normalizarNomeServico(nomeOriginal);
        if (!chave) return;

        if (!mapa.has(chave)) {
          mapa.set(chave, { nomeExibicao: nomeOriginal, profissionais: [] });
        }
        const entrada = mapa.get(chave);
        // Evita contar o mesmo colaborador duas vezes no mesmo serviço
        // (ex.: cadastro com entrada duplicada por engano).
        if (!entrada.profissionais.some((p) => p.id === c.id)) {
          entrada.profissionais.push({ id: c.id, nome: c.nome });
        }
      });
    });

    return Array.from(mapa.entries()).map(([chave, entrada]) => {
      const qtdProfissionais = entrada.profissionais.length;
      const qtdAtendimentos = calcularAtendimentosServico(entrada.nomeExibicao, agendamentos, periodo);
      const demanda = classificarDemandaServico(qtdAtendimentos);
      return {
        chave,
        nomeExibicao: entrada.nomeExibicao,
        qtdProfissionais,
        profissionais: entrada.profissionais,
        cobertura: classificarCoberturaServico(qtdProfissionais),
        qtdAtendimentos,
        demanda,
        dependencia: classificarDependenciaServico(qtdProfissionais, demanda),
      };
    }).sort((a, b) => a.nomeExibicao.localeCompare(b.nomeExibicao, 'pt-BR'));
  }

  /* ========================= fim Matriz de Competências ==================== */

  /* ============================================================================
   * 3.6 AVALIAÇÕES (FASE 4 — Evolução Pré-MVP)
   * ----------------------------------------------------------------------------
   * PRIMEIRA entidade genuinamente nova e persistida desde o início do projeto
   * multi-tenant (diferente de Matriz/Score, que são sempre derivados em tempo
   * real). Segue o mesmo padrão de "entidade de primeira classe" já usado por
   * colaboradores/agendamentos: chave namespaced por empresa
   * ("taph::{empresaId}::avaliacoes"), getX()/getXBruto()/salvarX().
   *
   * TODO O ACESSO A ESTA ENTIDADE, de qualquer tela (admin.html, futuramente
   * colab.html/Dashboard), deve passar pelo objeto AvaliacaoRepository exposto
   * no fim deste bloco — nunca lendo/escrevendo a chave de localStorage
   * diretamente. Isso é o que permite trocar a implementação de persistência
   * (hoje Tier 0 — ver nota abaixo) por um backend real no futuro sem precisar
   * alterar nenhuma tela que já usa o Repository.
   *
   * ⚠️ TIER 0 — SOLUÇÃO TEMPORÁRIA DE VALIDAÇÃO DO MVP, NÃO ARQUITETURA FINAL
   * ----------------------------------------------------------------------------
   * O TAPPH é 100% client-side (GitHub Pages, sem backend). Isso é suficiente
   * para todas as entidades anteriores porque quem lê e quem escreve sempre
   * foi o MESMO dispositivo (o salão). Avaliação quebra essa premissa: quem
   * escreve (cliente, no celular dele, dias depois do atendimento) NUNCA é o
   * mesmo dispositivo de quem precisa ler (o salão) — localStorage é isolado
   * por origem E por dispositivo/navegador, não existe truque de UX que
   * resolva isso.
   *
   * Por isso, a avaliação pública (avaliacao.html) NÃO grava a avaliação no
   * localStorage do salão (seria fisicamente impossível a partir de outro
   * dispositivo) — ela apenas CODIFICA a avaliação num "protocolo" de texto
   * (ver codificarProtocoloAvaliacao) que o próprio cliente reenvia ao salão
   * via WhatsApp (reaproveitando o padrão wa.me já usado no projeto). O salão
   * então cola esse protocolo numa tela de importação em admin.html, que
   * decodifica, VALIDA tudo de novo do zero (nunca confia no protocolo como
   * autoridade — ver salvarAvaliacaoInterna) e só então persiste de fato,
   * através do MESMO AvaliacaoRepository.salvar() usado internamente.
   *
   * Isso NÃO é uma sincronização real entre dispositivos — é reconciliação
   * manual, mediada pelo cliente. É deliberadamente rotulado como solução
   * temporária. Uma futura migração para backend (arquitetura PostgreSQL/VPS
   * já documentada) substituiria só a IMPLEMENTAÇÃO por trás do
   * AvaliacaoRepository — nenhuma tela que já o usa precisaria mudar.
   * ---------------------------------------------------------------------- */

  const KEY_AVALIACOES = () => chaveEmpresaAtiva('avaliacoes');
  const STATUS_AVALIACAO_VALIDOS = ['pendente', 'publicada', 'oculta'];
  const MAX_COMENTARIO_AVALIACAO = 500; // acima disso, truncado (não rejeitado) — ver salvarAvaliacaoInterna

  function getAvaliacoesBruto() {
    return lerArrayBruto(KEY_AVALIACOES());
  }

  /**
   * Lista avaliações já filtradas pela unidade em visualização (mesmo padrão
   * de getColabs()/getAgendamentos()). Aceita filtros opcionais adicionais.
   * @param {{colaboradorId?: number, status?: string}} [filtros]
   * @returns {Array}
   */
  function getAvaliacoes(filtros) {
    const visao = getUnidadeVisualizacaoId();
    let lista = getAvaliacoesBruto();
    if (visao != null) lista = lista.filter((a) => a.unidadeId === visao);
    if (filtros && filtros.colaboradorId != null) {
      lista = lista.filter((a) => a.colaboradorId === filtros.colaboradorId);
    }
    if (filtros && filtros.status) {
      lista = lista.filter((a) => a.status === filtros.status);
    }
    return lista;
  }

  /**
   * Verifica se já existe QUALQUER avaliação (de qualquer status) para um
   * agendamento — a trava de "1 avaliação por agendamento" (Fase 4, decisão
   * de produto: 2ª tentativa é sempre rejeitada, sem edição nesta fase).
   * Verifica em getAvaliacoesBruto() (não filtrado por unidade) porque a
   * checagem de duplicidade deve valer para a empresa inteira, independente
   * de qual unidade está em visualização no momento.
   * @param {number} agendamentoId
   * @returns {boolean}
   */
  function existeAvaliacaoParaAgendamento(agendamentoId) {
    return getAvaliacoesBruto().some((a) => a.agendamentoId === agendamentoId);
  }

  /**
   * Elegibilidade: só agendamentos com status 'concluido' podem ser
   * avaliados. Pendente, confirmado, cancelado e remarcado NUNCA são
   * elegíveis. Consultado no momento da IMPORTAÇÃO (não no momento em que o
   * cliente preenche o formulário em avaliacao.html — aquele dispositivo não
   * tem acesso aos dados reais do salão, ver nota Tier 0 acima).
   * @param {number} agendamentoId
   * @returns {boolean}
   */
  function agendamentoElegivelParaAvaliacao(agendamentoId) {
    const ag = getAgendamentos().find((a) => a.id === agendamentoId);
    return !!ag && ag.status === 'concluido';
  }

  /**
   * Persiste uma nova avaliação — ÚNICO ponto de escrita da entidade.
   * Revalida TUDO do zero (estrutura, agendamento, colaborador, elegibilidade,
   * duplicidade, nota, tamanho do comentário) — nunca confia no que veio de
   * fora (protocolo Tier 0 decodificado ou qualquer chamador futuro).
   *
   * empresaId/unidadeId NUNCA são aceitos do chamador: empresaId vem sempre
   * da sessão atual de quem está gravando (Tenant.getEmpresaAtivaId()), e
   * unidadeId é derivado do colaborador encontrado — nunca de um valor
   * enviado externamente. Isso é o que impede um protocolo malicioso/errado
   * de gravar dados na empresa/unidade erradas.
   *
   * Lança Error() em qualquer validação que falhe (mesmo padrão de
   * criarUnidade()/criarEmpresaComProprietario() já usado no projeto) — quem
   * chama deve envolver em try/catch e mostrar a mensagem ao usuário.
   *
   * @param {{agendamentoId:number, colaboradorId:number, servico?:string,
   *   clienteNome?:string, nota:number, comentario?:string}} dados
   * @returns {object} o registro de avaliação persistido
   */
  function salvarAvaliacaoInterna(dados) {
    if (!dados || typeof dados !== 'object') {
      throw new Error('Dados de avaliação inválidos.');
    }

    const agendamentoId = Number(dados.agendamentoId);
    if (!Number.isFinite(agendamentoId)) {
      throw new Error('Agendamento inválido.');
    }
    const ag = getAgendamentos().find((a) => a.id === agendamentoId);
    if (!ag) {
      throw new Error('Agendamento não encontrado nesta empresa.');
    }
    if (ag.status !== 'concluido') {
      throw new Error('Este atendimento ainda não está concluído — não é elegível para avaliação.');
    }

    const colaboradorId = Number(dados.colaboradorId);
    const colab = getColabsBruto().find((c) => c.id === colaboradorId);
    if (!colab) {
      throw new Error('Profissional não encontrado nesta empresa.');
    }

    if (existeAvaliacaoParaAgendamento(agendamentoId)) {
      throw new Error('Este atendimento já foi avaliado — apenas uma avaliação por agendamento é permitida.');
    }

    const nota = Number(dados.nota);
    if (!Number.isInteger(nota) || nota < 1 || nota > 5) {
      throw new Error('Nota inválida — deve ser um número inteiro de 1 a 5.');
    }

    let comentario = dados.comentario != null ? String(dados.comentario).trim() : '';
    if (comentario.length > MAX_COMENTARIO_AVALIACAO) {
      // Decisão técnica (documentada): TRUNCAR em vez de rejeitar — um
      // comentário genuíno não deve ser descartado inteiro por exceder o
      // limite; truncar preserva o feedback do cliente até o limite seguro.
      comentario = comentario.slice(0, MAX_COMENTARIO_AVALIACAO);
    }

    const servico = dados.servico ? String(dados.servico).trim() : String(ag.servico || '').trim();
    const clienteNome = dados.clienteNome ? String(dados.clienteNome).trim() : String(ag.clienteNome || '').trim();

    const ts = agora();
    const registro = {
      id: nextId(),
      empresaId: getEmpresaAtivaId(),      // SEMPRE da sessão atual — nunca do payload externo
      unidadeId: colab.unidadeId,          // SEMPRE derivado do colaborador — nunca do payload externo
      agendamentoId,
      colaboradorId,
      servico,
      clienteNome,
      nota,
      comentario,
      status: 'pendente',
      criadoEm: ts,
      atualizadoEm: ts,
    };

    const lista = getAvaliacoesBruto();
    lista.push(registro);
    salvarArrayBruto(KEY_AVALIACOES(), lista);
    return registro;
  }

  /**
   * Moderação: publica/oculta uma avaliação já existente. Nunca exclui
   * fisicamente o registro (decisão de produto da Fase 4) — só troca o
   * campo status, preservando histórico/auditoria.
   * @param {number} id
   * @param {'pendente'|'publicada'|'oculta'} novoStatus
   * @returns {object|null} o registro atualizado, ou null se não encontrado
   */
  function atualizarStatusAvaliacao(id, novoStatus) {
    if (STATUS_AVALIACAO_VALIDOS.indexOf(novoStatus) === -1) {
      throw new Error('Status de avaliação inválido: ' + novoStatus);
    }
    const lista = getAvaliacoesBruto();
    const idx = lista.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    lista[idx] = { ...lista[idx], status: novoStatus, atualizadoEm: agora() };
    salvarArrayBruto(KEY_AVALIACOES(), lista);
    return lista[idx];
  }

  /**
   * Métricas agregadas — preparadas para reuso futuro pelo Dashboard (Fase 5),
   * sem duplicar lógica lá. Considera SOMENTE avaliações com status
   * 'publicada' (avaliações ocultas nunca entram em nenhuma agregação,
   * pendentes também não — só contam depois de moderadas/publicadas).
   * @param {number} [colaboradorId] - se informado, métricas só daquele profissional
   * @returns {{quantidade:number, mediaGeral:number|null, distribuicao:Object<number,number>}}
   */
  function montarMetricasAvaliacoes(colaboradorId) {
    const publicadas = getAvaliacoes({ colaboradorId, status: 'publicada' });
    const quantidade = publicadas.length;
    const mediaGeral = quantidade ? publicadas.reduce((s, a) => s + a.nota, 0) / quantidade : null;
    const distribuicao = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    publicadas.forEach((a) => { if (distribuicao[a.nota] !== undefined) distribuicao[a.nota] += 1; });
    return { quantidade, mediaGeral, distribuicao };
  }

  /**
   * Protocolo Tier 0 — codifica uma avaliação preenchida no dispositivo do
   * cliente (avaliacao.html) num texto compacto que ele reenvia ao salão via
   * WhatsApp. Isto NÃO é persistência — é só serialização para transporte
   * manual. Usa Base64 seguro para UTF-8 (comentários com acentuação).
   * @param {object} payload
   * @returns {string} texto do protocolo, prefixado para fácil extração
   */
  function codificarProtocoloAvaliacao(payload) {
    const json = JSON.stringify({ v: 1, ...payload });
    const b64 = btoa(encodeURIComponent(json).replace(/%([0-9A-F]{2})/g, (_, p1) => String.fromCharCode('0x' + p1)));
    return 'TAPPH-AVAL:' + b64;
  }

  /**
   * Decodifica um protocolo Tier 0 recebido (colado na tela de importação do
   * admin). Retorna o objeto decodificado SEM validar seu conteúdo de
   * negócio — a validação real acontece em salvarAvaliacaoInterna(), que
   * nunca confia neste retorno como autoridade.
   * @param {string} texto - texto colado pelo usuário (pode conter texto extra ao redor)
   * @returns {object} payload decodificado
   * @throws {Error} se o protocolo não puder ser localizado/decodificado
   */
  function decodificarProtocoloAvaliacao(texto) {
    if (!texto) throw new Error('Nada para importar.');
    const match = String(texto).match(/TAPPH-AVAL:([A-Za-z0-9+/=]+)/);
    if (!match) throw new Error('Protocolo de avaliação não encontrado no texto colado.');
    let json;
    try {
      json = decodeURIComponent(atob(match[1]).split('').map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
    } catch (e) {
      throw new Error('Protocolo corrompido ou inválido.');
    }
    let payload;
    try { payload = JSON.parse(json); } catch (e) { throw new Error('Protocolo corrompido ou inválido.'); }
    if (!payload || typeof payload !== 'object') throw new Error('Protocolo corrompido ou inválido.');
    return payload;
  }

  /**
   * AvaliacaoRepository — ÚNICO ponto de contato entre as telas (admin.html,
   * futuramente colab.html/Dashboard) e a persistência de Avaliações.
   * A implementação por trás (hoje: localStorage namespaced por empresa,
   * alimentado pelo protocolo Tier 0) pode ser substituída inteiramente no
   * futuro (API/backend real) sem que nenhuma tela que use este objeto
   * precise mudar uma linha — ver nota "TIER 0" no topo deste bloco.
   */
  const AvaliacaoRepository = {
    listar(filtros) { return getAvaliacoes(filtros); },
    salvar(dados) { return salvarAvaliacaoInterna(dados); },
    existeParaAgendamento(agendamentoId) { return existeAvaliacaoParaAgendamento(agendamentoId); },
    elegivel(agendamentoId) { return agendamentoElegivelParaAvaliacao(agendamentoId); },
    atualizarStatus(id, status) { return atualizarStatusAvaliacao(id, status); },
    metricas(colaboradorId) { return montarMetricasAvaliacoes(colaboradorId); },
  };

  /* ========================= fim Avaliações ==================== */

  /* ---------------------------------------------------------------------- *
   * 4. EXPORTAÇÃO GLOBAL
   * ---------------------------------------------------------------------- */

  window.getColabs = getColabs;
  window.getColabsBruto = getColabsBruto;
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

  window.normalizarNomeServico = normalizarNomeServico;
  window.montarMatrizCompetencias = montarMatrizCompetencias;
  window.classificarCoberturaServico = classificarCoberturaServico;
  window.classificarDemandaServico = classificarDemandaServico;
  window.calcularAtendimentosServico = calcularAtendimentosServico;
  window.classificarDependenciaServico = classificarDependenciaServico;

  window.AvaliacaoRepository = AvaliacaoRepository;
  window.getAvaliacoes = getAvaliacoes;
  window.codificarProtocoloAvaliacao = codificarProtocoloAvaliacao;
  window.decodificarProtocoloAvaliacao = decodificarProtocoloAvaliacao;
})();
