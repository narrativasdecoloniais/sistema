"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, BookMarked, ExternalLink, FileText, FileUp, Pencil, Plus, Trash2 } from "lucide-react";
import Botao from "@/components/forms/Botao";
import CampoRichText from "@/components/forms/CampoRichText";
import CabecalhoSecao from "../CabecalhoSecao";
import CampoTexto from "../CampoTexto";
import ModalConfirmacao from "../ModalConfirmacao";
import VolumeAnaisAnteriorForm from "./VolumeAnaisAnteriorForm";
import { useToast } from "../ToastProvider";
import { apiClient } from "@/lib/apiClient";
import { formatarTamanhoArquivo, richTextOuNulo, URL_SITE } from "@/lib/anais";
import { extrairErros, normalizarIssn, periodicoAnaisSchema } from "@/lib/validacao";
import { paraNumeroRomano } from "@/lib/romanos";
import styles from "../EdicaoForm.module.scss";
import estilosTabela from "../AvaliacaoSubmissoesPainel.module.scss";
import estilos from "./AnaisPainel.module.scss";
import estilosAba from "./AnaisPeriodicoAba.module.scss";

const TAMANHO_MAX_PDF = 100 * 1024 * 1024;

function formInicial(periodico) {
  return {
    titulo: periodico?.titulo || "",
    subtitulo: periodico?.subtitulo || "",
    apresentacao: periodico?.apresentacao || "",
    issn: periodico?.issn || "",
    editora: periodico?.editora || "",
    localPublicacao: periodico?.localPublicacao || "",
    periodicidade: periodico?.periodicidade || "",
  };
}

function formatarData(iso) {
  return iso ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso)) : "";
}

// O periódico "Anais do Narrativas" como um todo — a página /anais, que é a
// URL do ISSN — e os volumes publicados antes do sistema (só PDF). Vale para
// todas as edições, diferente das outras abas desta tela.
export default function AnaisPeriodicoAba() {
  const { notificar } = useToast();
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState("");
  const [form, setForm] = useState(formInicial(null));
  const [erros, setErros] = useState({});
  const [salvando, setSalvando] = useState(false);
  const [volumes, setVolumes] = useState([]);
  const [volumeEmEdicao, setVolumeEmEdicao] = useState(null); // {} = novo
  const [volumeAExcluir, setVolumeAExcluir] = useState(null);
  const [excluindo, setExcluindo] = useState(false);
  const [enviandoPdfDe, setEnviandoPdfDe] = useState(null);
  const inputPdfRef = useRef(null);
  const volumeDoPdfRef = useRef(null);

  const carregar = useCallback(async () => {
    try {
      const dados = await apiClient.get("/anais-periodico");
      setForm(formInicial(dados.periodico));
      setVolumes(dados.volumes);
      setErroCarga("");
    } catch (erro) {
      setErroCarga(erro.message);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  function alterar(campo, valor) {
    setForm((atual) => ({ ...atual, [campo]: valor }));
    if (erros[campo]) setErros((atual) => ({ ...atual, [campo]: undefined }));
  }

  async function salvarPeriodico(evento) {
    evento.preventDefault();
    const dados = { ...form, apresentacao: richTextOuNulo(form.apresentacao) };
    const resultado = periodicoAnaisSchema.safeParse(dados);
    if (!resultado.success) {
      setErros(extrairErros(resultado));
      notificar("Revise os campos destacados.", "erro");
      return;
    }
    setErros({});
    setSalvando(true);
    try {
      const resposta = await apiClient.put("/anais-periodico", dados);
      setForm(formInicial(resposta.periodico));
      notificar(resposta.mensagem);
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setSalvando(false);
    }
  }

  function escolherPdf(volume) {
    volumeDoPdfRef.current = volume;
    inputPdfRef.current?.click();
  }

  async function enviarPdf(evento) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = "";
    const volume = volumeDoPdfRef.current;
    if (!arquivo || !volume) return;
    if (arquivo.type !== "application/pdf") {
      notificar("Escolha um arquivo PDF.", "erro");
      return;
    }
    if (arquivo.size > TAMANHO_MAX_PDF) {
      notificar("O PDF pode ter no máximo 100 MB.", "erro");
      return;
    }
    setEnviandoPdfDe(volume.id);
    try {
      const resposta = await apiClient.put(`/anais-periodico/volumes/${volume.id}/pdf`, arquivo);
      notificar(resposta.mensagem);
      await carregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setEnviandoPdfDe(null);
    }
  }

  async function excluirVolume() {
    setExcluindo(true);
    try {
      const resposta = await apiClient.delete(`/anais-periodico/volumes/${volumeAExcluir.id}`);
      notificar(resposta.mensagem);
      setVolumeAExcluir(null);
      await carregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setExcluindo(false);
    }
  }

  if (carregando) return <p className={estilosTabela.textoApoio}>Carregando…</p>;
  if (erroCarga) return <p className={estilos.erro}>{erroCarga}</p>;

  // O domínio em que o admin está aberto é o do site — não depende de
  // NEXT_PUBLIC_SITE_URL estar configurada (sem ela, URL_SITE é localhost).
  // Só roda no navegador: o primeiro render é o "Carregando…".
  const origem = typeof window !== "undefined" ? window.location.origin : URL_SITE;

  return (
    <div className={estilosAba.aba}>
      <p className={estilos.aviso}>
        Esta aba vale para <strong>todas as edições</strong>. Ela monta a página{" "}
        <a href={`${origem}/anais`} target="_blank" rel="noopener noreferrer">
          {origem.replace(/^https?:\/\//, "")}/anais
        </a>
        , que reúne todas as edições dos Anais. É esse endereço que vai no pedido de ISSN: ele é único, não tem
        número de edição e cada edição tem a própria página com o PDF.
      </p>

      <form className={styles.formulario} onSubmit={salvarPeriodico} noValidate>
        <div className={styles.secao}>
          <CabecalhoSecao
            Icone={BookMarked}
            titulo="Identificação do periódico"
            descricao="O título registrado no ISSN deve ser exatamente o mesmo em todas as edições. O ISSN identifica o periódico como um todo, não uma edição."
          />
          <div className={styles.camposSecao}>
            <CampoTexto
              id="periodico-titulo"
              rotulo="Título do periódico"
              value={form.titulo}
              maxLength={300}
              onChange={(e) => alterar("titulo", e.target.value)}
              erro={erros.titulo}
            />
            <CampoTexto
              id="periodico-subtitulo"
              rotulo="Subtítulo (opcional)"
              value={form.subtitulo}
              maxLength={300}
              onChange={(e) => alterar("subtitulo", e.target.value)}
              erro={erros.subtitulo}
            />
            <div className={styles.linha}>
              <CampoTexto
                id="periodico-issn"
                rotulo="ISSN (quando for concedido)"
                value={form.issn}
                placeholder="0000-0000"
                maxLength={20}
                onChange={(e) => alterar("issn", e.target.value)}
                onBlur={() =>
                  setErros((atual) => ({
                    ...atual,
                    issn:
                      form.issn.trim() && !normalizarIssn(form.issn)
                        ? "ISSN inválido — confira os 8 dígitos (ex. 1234-5679)"
                        : undefined,
                  }))
                }
                erro={erros.issn}
              />
              <CampoTexto
                id="periodico-periodicidade"
                rotulo="Periodicidade"
                value={form.periodicidade}
                placeholder="Anual"
                maxLength={60}
                onChange={(e) => alterar("periodicidade", e.target.value)}
                erro={erros.periodicidade}
              />
            </div>
            <div className={styles.linha}>
              <CampoTexto
                id="periodico-editora"
                rotulo="Editora (opcional)"
                value={form.editora}
                maxLength={200}
                onChange={(e) => alterar("editora", e.target.value)}
                erro={erros.editora}
              />
              <CampoTexto
                id="periodico-local"
                rotulo="Local de publicação (opcional)"
                value={form.localPublicacao}
                maxLength={120}
                onChange={(e) => alterar("localPublicacao", e.target.value)}
                erro={erros.localPublicacao}
              />
            </div>
          </div>
        </div>

        <div className={styles.secao}>
          <CabecalhoSecao
            Icone={FileText}
            titulo="Apresentação do periódico"
            descricao="Texto de abertura da página /anais, sobre os Anais como um todo. A apresentação de cada edição continua na aba Configurações dela."
          />
          <div className={styles.camposSecao}>
            <CampoRichText
              id="periodico-apresentacao"
              rotulo="Texto da apresentação"
              value={form.apresentacao}
              onChange={(valor) => alterar("apresentacao", valor)}
              erro={erros.apresentacao}
              ferramentas={["titulos", "negrito", "italico", "lista", "listaNumerada", "link"]}
              permitirTabela
              alto
            />
          </div>
        </div>

        <div className={estilos.rodapeFormulario}>
          <Botao type="submit" carregando={salvando}>
            Salvar periódico
          </Botao>
        </div>
      </form>

      <section className={styles.secao}>
        <CabecalhoSecao
          Icone={Archive}
          titulo="Edições anteriores ao sistema"
          descricao="Anais publicados antes deste site, que só existem em PDF. Cada volume ganha uma página própria em /anais/endereço, com os dados da publicação e o download. O PDF fica hospedado aqui (não use links do Drive ou do Even3), e o volume só aparece no site depois que o PDF for enviado."
        />
        <div className={estilosAba.acoesVolumes}>
          <Botao type="button" variante="secundario" onClick={() => setVolumeEmEdicao({})}>
            <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
            Adicionar volume
          </Botao>
        </div>

        <input
          ref={inputPdfRef}
          type="file"
          accept="application/pdf"
          className={estilosAba.inputOculto}
          onChange={enviarPdf}
          tabIndex={-1}
          aria-hidden="true"
        />

        {volumes.length === 0 ? (
          <p className={estilosTabela.textoApoio}>Nenhum volume anterior cadastrado.</p>
        ) : (
          <ul className={estilosAba.listaVolumes}>
            {volumes.map((volume) => (
              <li key={volume.id} className={estilosAba.volume}>
                <div className={estilosAba.dadosVolume}>
                  <span className={estilosAba.eyebrowVolume}>
                    {[`${paraNumeroRomano(volume.numeroEdicao)} edição`, volume.anoEvento].filter(Boolean).join(" · ")}
                  </span>
                  <span className={estilosAba.tituloVolume}>{volume.titulo}</span>
                  <span className={estilosAba.metaVolume}>/anais/{volume.slug}</span>
                  {volume.pdfUrl ? (
                    <span className={estilosAba.metaVolume}>
                      PDF enviado em {formatarData(volume.pdfEnviadoEm)}
                      {volume.pdfTamanho ? ` · ${formatarTamanhoArquivo(volume.pdfTamanho)}` : ""} · no site
                    </span>
                  ) : (
                    <span className={estilosAba.pendente}>Sem PDF — ainda não aparece no site</span>
                  )}
                </div>
                <div className={estilosAba.acoesVolume}>
                  <Botao
                    type="button"
                    variante={volume.pdfUrl ? "secundario" : "primario"}
                    carregando={enviandoPdfDe === volume.id}
                    disabled={Boolean(enviandoPdfDe)}
                    onClick={() => escolherPdf(volume)}
                  >
                    <FileUp size={18} strokeWidth={1.5} aria-hidden="true" />
                    {volume.pdfUrl ? "Trocar PDF" : "Enviar PDF"}
                  </Botao>
                  {volume.pdfUrl && (
                    <a
                      href={`${origem}/anais/${volume.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={estilos.linkPublico}
                    >
                      <ExternalLink size={16} strokeWidth={1.5} aria-hidden="true" />
                      Ver no site
                    </a>
                  )}
                  <button
                    type="button"
                    className={estilosTabela.botaoIcone}
                    aria-label={`Editar ${volume.titulo}`}
                    title="Editar"
                    onClick={() => setVolumeEmEdicao(volume)}
                  >
                    <Pencil size={18} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`${estilosTabela.botaoIcone} ${estilosTabela.botaoIconePerigo}`}
                    aria-label={`Excluir ${volume.titulo}`}
                    title="Excluir"
                    onClick={() => setVolumeAExcluir(volume)}
                  >
                    <Trash2 size={18} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {volumeEmEdicao && (
        <VolumeAnaisAnteriorForm
          volume={volumeEmEdicao.id ? volumeEmEdicao : null}
          aoFechar={() => setVolumeEmEdicao(null)}
          aoSalvar={async () => {
            setVolumeEmEdicao(null);
            await carregar();
          }}
        />
      )}

      {volumeAExcluir && (
        <ModalConfirmacao
          titulo="Excluir volume"
          mensagem={`O volume "${volumeAExcluir.titulo}" e o PDF dele saem do site, e o endereço /anais/${volumeAExcluir.slug} deixa de funcionar. Links já divulgados (inclusive o informado ao ISSN) quebram.`}
          rotuloConfirmar="Excluir volume"
          perigo
          confirmando={excluindo}
          onConfirmar={excluirVolume}
          onCancelar={() => setVolumeAExcluir(null)}
        />
      )}
    </div>
  );
}
