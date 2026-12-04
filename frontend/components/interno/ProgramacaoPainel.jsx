"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FileDown, Plus, Ticket, X } from "lucide-react";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import ptBrLocale from "@fullcalendar/core/locales/pt-br";
import Botao from "@/components/forms/Botao";
import Modal from "./Modal";
import AtividadeForm from "./AtividadeForm";
import useAvisoMudanca from "./useAvisoMudanca";
import ModalDuplicarAtividade from "./ModalDuplicarAtividade";
import SeletorDiaProgramacao from "./SeletorDiaProgramacao";
import CampoTexto from "./CampoTexto";
import CampoSelecao from "./CampoSelecao";
import { normalizarTexto } from "./useTabela";
import { useToast } from "./ToastProvider";
import { apiClient } from "@/lib/apiClient";
import { agruparAtividadesPorDia } from "@/lib/inscricao";
import { formatarDiaAtividade, formatarFaixaHorario } from "@/lib/publico";
import { criarMapaCores, corPorMapa } from "@/lib/coresAtividade";
import { baixarPdfProgramacao } from "@/lib/pdfProgramacao";
import styles from "./ProgramacaoPainel.module.scss";

// Faixa de horas visível na grade, calculada a partir das próprias
// atividades do dia (com 1h de folga em cada ponta) em vez de um valor fixo
// que cortaria atividades cadastradas fora de uma janela hardcoded.
function calcularFaixaHoras(atividadesDoDia) {
  if (atividadesDoDia.length === 0) {
    return { min: "08:00:00", max: "20:00:00" };
  }

  let minMinutos = Infinity;
  let maxMinutos = -Infinity;

  for (const atividade of atividadesDoDia) {
    const inicio = new Date(atividade.inicioAtividade);
    const fim = new Date(atividade.fimAtividade);
    minMinutos = Math.min(minMinutos, inicio.getUTCHours() * 60 + inicio.getUTCMinutes());
    maxMinutos = Math.max(maxMinutos, fim.getUTCHours() * 60 + fim.getUTCMinutes());
  }

  const horaMin = Math.max(0, Math.floor(minMinutos / 60) - 1);
  const horaMax = Math.min(24, Math.ceil(maxMinutos / 60) + 1);

  return {
    min: `${String(horaMin).padStart(2, "0")}:00:00`,
    max: `${String(horaMax).padStart(2, "0")}:00:00`,
  };
}

const FILTROS_VAZIOS = { busca: "", tipo: "", local: "", inscricao: "" };

// A busca olha nome, local e pessoas envolvidas (sem acento/caixa) — no dia
// cheio é comum lembrar só de quem facilita a atividade, não do título.
function atendeFiltros(atividade, filtros, buscaNormalizada) {
  if (filtros.tipo && atividade.tipoAtividadeId !== filtros.tipo) return false;
  if (filtros.local && (atividade.local || "") !== filtros.local) return false;
  if (filtros.inscricao === "SIM" && !atividade.exigeInscricao) return false;
  if (filtros.inscricao === "NAO" && atividade.exigeInscricao) return false;
  if (!buscaNormalizada) return true;

  const textos = [atividade.nome, atividade.local, ...(atividade.pessoas || []).map((pessoa) => pessoa.nome)];
  return textos.some((texto) => normalizarTexto(texto).includes(buscaNormalizada));
}

function paraEvento(atividade, mapaCores) {
  const cor = corPorMapa(mapaCores, atividade.tipoAtividade?.nome);
  return {
    id: atividade.id,
    title: atividade.nome,
    start: atividade.inicioAtividade,
    end: atividade.fimAtividade,
    backgroundColor: cor,
    // Borda fixa (cor de fundo do cartão, não a cor do evento) — separa
    // visualmente blocos vizinhos da mesma trilha, que sem isso se fundem
    // num retângulo só quando estão lado a lado ou empilhados.
    borderColor: "var(--superficie)",
    textColor: "#ffffff",
    extendedProps: { atividade },
  };
}

// Colunas simultâneas ordenadas por duração (mais longa primeiro/mais à
// esquerda) — atividades que tomam o dia inteiro (ex: "Casa das Mestras")
// funcionam como pano de fundo e ficam mais legíveis ancoradas à esquerda,
// com as sessões mais pontuais fluindo à direita. Quando a duração empata
// (comum — várias sessões de trilhas diferentes todas 8h-12h, por exemplo),
// o FullCalendar por padrão decidiria a ordem por título, o que espalha
// sessões da mesma trilha (ex: "Narrativinhas") em colunas não-adjacentes;
// por isso o desempate é por tipo de atividade primeiro.
function ordenarEventos(a, b) {
  if (a.duration !== b.duration) return b.duration - a.duration;
  const tipoA = a.extendedProps?.atividade?.tipoAtividade?.nome || "";
  const tipoB = b.extendedProps?.atividade?.tipoAtividade?.nome || "";
  if (tipoA !== tipoB) return tipoA.localeCompare(tipoB);
  return (a.title || "").localeCompare(b.title || "");
}

function renderizarEvento(arg) {
  const { atividade } = arg.event.extendedProps;
  return (
    <div className={styles.evento}>
      <span className={styles.eventoHorario}>{arg.timeText}</span>
      <span className={styles.eventoNome}>{atividade.nome}</span>
      {atividade.local && <span className={styles.eventoLocal}>{atividade.local}</span>}
      {atividade.exigeInscricao && (
        <span className={styles.eventoInscricao}>
          <Ticket size={12} strokeWidth={1.5} aria-hidden="true" />
          Exige inscrição
        </span>
      )}
    </div>
  );
}

export default function ProgramacaoPainel({ edicao, atividadesIniciais, tiposAtividade, tiposParticipacao }) {
  const avisoMudanca = useAvisoMudanca(edicao.id);
  const router = useRouter();
  const { notificar } = useToast();
  const edicaoId = edicao.id;

  const [atividades, setAtividades] = useState(atividadesIniciais);
  const [chaveDiaSelecionado, setChaveDiaSelecionado] = useState(null);
  const [atividadeEmEdicao, setAtividadeEmEdicao] = useState(null);
  const [modalAberto, setModalAberto] = useState(false);
  const [duplicandoAtividade, setDuplicandoAtividade] = useState(null);
  const [duplicataCriada, setDuplicataCriada] = useState(null);
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [filtros, setFiltros] = useState(FILTROS_VAZIOS);

  const dias = useMemo(() => agruparAtividadesPorDia(atividades), [atividades]);
  const diaAtivo = dias.find((dia) => dia.chave === chaveDiaSelecionado) ?? dias[0] ?? null;
  const mapaCores = useMemo(() => criarMapaCores(tiposAtividade), [tiposAtividade]);

  const locais = useMemo(
    () =>
      [...new Set(atividades.map((atividade) => atividade.local).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "pt-BR")
      ),
    [atividades]
  );
  // Só os tipos que aparecem na programação — o catálogo é global e traria
  // opções que não filtram nada nesta edição.
  const tiposUsados = useMemo(() => {
    const ids = new Set(atividades.map((atividade) => atividade.tipoAtividadeId));
    return tiposAtividade.filter((tipo) => ids.has(tipo.id));
  }, [atividades, tiposAtividade]);

  const filtrando = Object.values(filtros).some((valor) => valor.trim() !== "");
  const buscaNormalizada = normalizarTexto(filtros.busca.trim());
  const filtrar = (lista) =>
    filtrando ? lista.filter((atividade) => atendeFiltros(atividade, filtros, buscaNormalizada)) : lista;

  // Resultados de todos os dias, na ordem da programação — clicar abre a
  // edição sem precisar achar o bloco na grade.
  const resultados = filtrando ? dias.flatMap((dia) => filtrar(dia.atividades)) : [];
  const atividadesVisiveis = diaAtivo ? filtrar(diaAtivo.atividades) : [];
  const eventos = atividadesVisiveis.map((atividade) => paraEvento(atividade, mapaCores));
  const faixaHoras = useMemo(() => calcularFaixaHoras(diaAtivo?.atividades ?? []), [diaAtivo]);

  function abrirCriacao() {
    setAtividadeEmEdicao(null);
    setModalAberto(true);
  }

  function alterarFiltro(campo, valor) {
    setFiltros((atual) => ({ ...atual, [campo]: valor }));
  }

  // Leva a grade pro dia do resultado, pra que ao fechar o modal a atividade
  // esteja à vista no contexto do dia.
  function abrirResultado(atividade) {
    const dia = dias.find((item) => item.atividades.some((outra) => outra.id === atividade.id));
    if (dia) setChaveDiaSelecionado(dia.chave);
    abrirEdicao(atividade);
  }

  function abrirEdicao(atividade) {
    setAtividadeEmEdicao(atividade);
    setModalAberto(true);
  }

  function fecharModal() {
    setModalAberto(false);
    setAtividadeEmEdicao(null);
  }

  function abrirDuplicacao(atividade) {
    fecharModal();
    setDuplicandoAtividade(atividade);
  }

  function aoDuplicar(atividadeCriada) {
    setAtividades((atual) => [...atual, atividadeCriada]);
    setDuplicandoAtividade(null);
    setDuplicataCriada(atividadeCriada);
    router.refresh();
  }

  function aoSalvarFormulario(atividadeSalva) {
    avisoMudanca.verificar(atividadeEmEdicao, atividadeSalva);
    setAtividades((atual) => {
      const jaExiste = atual.some((item) => item.id === atividadeSalva.id);
      return jaExiste
        ? atual.map((item) => (item.id === atividadeSalva.id ? atividadeSalva : item))
        : [...atual, atividadeSalva];
    });
    fecharModal();
    router.refresh();
  }

  async function excluirAtividade(id) {
    try {
      await apiClient.delete(`/edicoes/${edicaoId}/atividades/${id}`);
      setAtividades((atual) => atual.filter((item) => item.id !== id));
      notificar("Atividade excluída com sucesso.");
      fecharModal();
      router.refresh();
    } catch (erro) {
      notificar(erro.message, "erro");
    }
  }

  async function baixarPdf() {
    setGerandoPdf(true);
    try {
      await baixarPdfProgramacao(edicao, atividades);
    } catch {
      notificar("Não foi possível gerar o PDF. Tente novamente.", "erro");
    } finally {
      setGerandoPdf(false);
    }
  }

  async function aoMudarHorario(info) {
    const anterior = atividades.find((item) => item.id === info.event.id);
    try {
      const resposta = await apiClient.patch(`/edicoes/${edicaoId}/atividades/${info.event.id}/horario`, {
        inicioAtividade: info.event.start.toISOString(),
        fimAtividade: info.event.end.toISOString(),
      });
      setAtividades((atual) =>
        atual.map((item) => (item.id === resposta.atividade.id ? resposta.atividade : item))
      );
      notificar("Horário atualizado com sucesso.");
      avisoMudanca.verificar(anterior, resposta.atividade);
      router.refresh();
    } catch (erro) {
      notificar(erro.message, "erro");
      info.revert();
    }
  }

  return (
    <div className={styles.pagina}>
      <div className={styles.cabecalho}>
        <div>
          <h1 className={styles.titulo}>Programação</h1>
          <p className={styles.descricao}>
            Arraste uma atividade para mudar o horário, redimensione para mudar a duração, ou
            clique para editar todos os campos.
          </p>
        </div>
        <div className={styles.acoesCabecalho}>
          <Botao
            type="button"
            variante="secundario"
            onClick={baixarPdf}
            disabled={gerandoPdf || dias.length === 0}
          >
            <FileDown size={18} strokeWidth={1.5} aria-hidden="true" />
            {gerandoPdf ? "Gerando PDF..." : "Baixar PDF"}
          </Botao>
          <Botao type="button" onClick={abrirCriacao}>
            <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
            Nova atividade
          </Botao>
        </div>
      </div>

      {dias.length === 0 ? (
        <div className={styles.vazio}>
          <p>Nenhuma atividade cadastrada ainda.</p>
          <p className={styles.vazioApoio}>
            Cadastre atividades em Atividades para vê-las aqui na agenda.
          </p>
        </div>
      ) : (
        <>
          <div className={styles.filtros} role="search" aria-label="Buscar e filtrar atividades">
            <div className={styles.filtroBusca}>
              <CampoTexto
                id="buscaProgramacao"
                rotulo="Buscar atividade"
                type="search"
                value={filtros.busca}
                onChange={(evento) => alterarFiltro("busca", evento.target.value)}
                placeholder="Nome, local ou pessoa envolvida"
              />
            </div>
            <CampoSelecao
              id="filtroTipoProgramacao"
              rotulo="Tipo de atividade"
              value={filtros.tipo}
              onChange={(evento) => alterarFiltro("tipo", evento.target.value)}
            >
              <option value="">Todos</option>
              {tiposUsados.map((tipo) => (
                <option key={tipo.id} value={tipo.id}>
                  {tipo.nome}
                </option>
              ))}
            </CampoSelecao>
            <CampoSelecao
              id="filtroLocalProgramacao"
              rotulo="Local"
              value={filtros.local}
              onChange={(evento) => alterarFiltro("local", evento.target.value)}
            >
              <option value="">Todos</option>
              {locais.map((local) => (
                <option key={local} value={local}>
                  {local}
                </option>
              ))}
            </CampoSelecao>
            <CampoSelecao
              id="filtroInscricaoProgramacao"
              rotulo="Inscrição"
              value={filtros.inscricao}
              onChange={(evento) => alterarFiltro("inscricao", evento.target.value)}
            >
              <option value="">Todas</option>
              <option value="SIM">Exige inscrição</option>
              <option value="NAO">Não exige inscrição</option>
            </CampoSelecao>
          </div>

          {filtrando && (
            <section className={styles.resultados} aria-labelledby="tituloResultadosProgramacao">
              <div className={styles.resultadosCabecalho}>
                <h2 id="tituloResultadosProgramacao" className={styles.resultadosTitulo} aria-live="polite">
                  {resultados.length === 0
                    ? "Nenhuma atividade encontrada"
                    : `${resultados.length} ${resultados.length === 1 ? "atividade encontrada" : "atividades encontradas"}`}
                </h2>
                <Botao type="button" variante="secundario" onClick={() => setFiltros(FILTROS_VAZIOS)}>
                  <X size={16} strokeWidth={1.5} aria-hidden="true" />
                  Limpar filtros
                </Botao>
              </div>
              {resultados.length === 0 ? (
                <p className={styles.resultadosVazio}>
                  Confira a grafia ou limpe os filtros para ver toda a programação.
                </p>
              ) : (
                <ul className={styles.listaResultados}>
                  {resultados.map((atividade) => {
                    const { diaSemana, dataCurta } = formatarDiaAtividade(atividade.inicioAtividade);
                    return (
                      <li key={atividade.id}>
                        <button
                          type="button"
                          className={styles.resultado}
                          onClick={() => abrirResultado(atividade)}
                        >
                          <span
                            className={styles.resultadoCor}
                            style={{ background: corPorMapa(mapaCores, atividade.tipoAtividade?.nome) }}
                            aria-hidden="true"
                          />
                          <span className={styles.resultadoTexto}>
                            <span className={styles.resultadoNome}>{atividade.nome}</span>
                            <span className={styles.resultadoDetalhe}>
                              {diaSemana} {dataCurta} ·{" "}
                              {formatarFaixaHorario(atividade.inicioAtividade, atividade.fimAtividade)}
                              {atividade.local && ` · ${atividade.local}`}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          <SeletorDiaProgramacao
            dias={dias}
            chaveAtiva={diaAtivo?.chave}
            onSelecionar={setChaveDiaSelecionado}
          />

          <div className={styles.calendarioWrapper}>
            <div className={styles.calendarioMinLargura}>
              <FullCalendar
                key={diaAtivo.chave}
                plugins={[timeGridPlugin, interactionPlugin]}
                initialView="timeGridDay"
                initialDate={diaAtivo.chave}
                timeZone="UTC"
                locale={ptBrLocale}
                headerToolbar={false}
                dayHeaders={false}
                allDaySlot={false}
                height="75vh"
                scrollTime={faixaHoras.min}
                slotMinTime={faixaHoras.min}
                slotMaxTime={faixaHoras.max}
                slotDuration="00:30:00"
                snapDuration="00:15:00"
                editable
                eventResizableFromStart
                eventDurationEditable
                events={eventos}
                eventOrder={ordenarEventos}
                eventContent={renderizarEvento}
                eventClick={(info) => abrirEdicao(info.event.extendedProps.atividade)}
                eventDrop={aoMudarHorario}
                eventResize={aoMudarHorario}
              />
            </div>
          </div>
        </>
      )}

      {modalAberto && (
        <Modal titulo={atividadeEmEdicao ? "Editar atividade" : "Nova atividade"} onFechar={fecharModal}>
          <AtividadeForm
            edicaoId={edicaoId}
            atividadeInicial={atividadeEmEdicao}
            tiposAtividade={tiposAtividade}
            tiposParticipacao={tiposParticipacao}
            aoSalvar={aoSalvarFormulario}
            aoCancelar={fecharModal}
            aoExcluir={excluirAtividade}
            aoDuplicar={abrirDuplicacao}
          />
        </Modal>
      )}

      {avisoMudanca.modal}

      {duplicandoAtividade && (
        <ModalDuplicarAtividade
          edicaoId={edicaoId}
          atividade={duplicandoAtividade}
          onCancelar={() => setDuplicandoAtividade(null)}
          onDuplicar={aoDuplicar}
        />
      )}

      {duplicataCriada && (
        <Modal titulo="Atividade duplicada" onFechar={() => setDuplicataCriada(null)}>
          <div className={styles.corpoSucesso}>
            <p className={styles.mensagemSucesso}>
              &quot;{duplicataCriada.nome}&quot; foi duplicada com sucesso, incluindo{" "}
              {duplicataCriada.pessoas?.length || 0} pessoa(s) envolvida(s).
            </p>
            <div className={styles.acoesSucesso}>
              <Botao type="button" onClick={() => setDuplicataCriada(null)}>
                OK
              </Botao>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
