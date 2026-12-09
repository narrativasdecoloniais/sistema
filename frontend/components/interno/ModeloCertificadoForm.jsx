"use client";

import { useMemo, useRef, useState } from "react";
import { Copy, Eye, Save } from "lucide-react";
import Botao from "@/components/forms/Botao";
import CampoRichText from "@/components/forms/CampoRichText";
import CampoLogo from "./CampoLogo";
import CampoIntervalo from "./CampoIntervalo";
import CampoNumero from "./CampoNumero";
import CampoCheckbox from "./CampoCheckbox";
import CampoRadioSecao from "./CampoRadioSecao";
import CampoTexto from "./CampoTexto";
import CampoSelecao from "./CampoSelecao";
import PreviaCertificado from "./PreviaCertificado";
import PreviaVersoCertificado from "./PreviaVersoCertificado";
import SimulacaoPrevia, { gruposVisiveis, valoresSimulados } from "./SimulacaoPrevia";
import { useToast } from "./ToastProvider";
import { salvarBlob } from "@/lib/apiClient";
import { modeloCertificadoSchema } from "@/lib/validacao";
import {
  TIPOS_LIBERADOS_COM_RESULTADO,
  avisosFundo,
  certificadosAdmin,
  documentoDoTipo,
  limitesPosicaoQr,
  paginaCertificado,
  tituloVersoPadrao,
} from "@/lib/certificados";
import stylesCampo from "./CampoPrime.module.scss";
import estilosResultado from "./ResultadoSubmissoesPainel.module.scss";
import styles from "./CertificadosPainel.module.scss";

const TAMANHO_MAX_FUNDO = 20 * 1024 * 1024;

// Campos do formulário = campos editáveis de ModeloCertificado.
export const CAMPOS_MODELO = [
  "imagemFundo",
  "texto",
  "margemSuperior",
  "margemInferior",
  "margemEsquerda",
  "margemDireita",
  "alinhamento",
  "alinhamentoVertical",
  "fonte",
  "tamanhoFonte",
  "entrelinha",
  "corTexto",
  "esquerdaQr",
  "topoQr",
  "tamanhoQr",
  "alinhamentoCodigoQr",
  "corQr",
  "cargaHoraria",
  // Usa o layout padrão da edição no lugar dos campos de layout deste modelo.
  "usarLayoutPadrao",
  // Verso com as atividades (só participação no evento).
  "versoAtividades",
  "tituloVerso",
  "imagemFundoVerso",
  "margemVersoHorizontal",
  "margemVersoVertical",
  "corDestaqueVerso",
];

const CAMPOS_VERSO = CAMPOS_MODELO.filter((campo) => /Verso$/.test(campo) || campo === "versoAtividades");

// "Copiar layout" leva o fundo e a posição/tipografia/QR da frente — o texto,
// a carga horária e o verso são de cada tipo.
const CAMPOS_LAYOUT = CAMPOS_MODELO.filter(
  (campo) => !["texto", "cargaHoraria", "usarLayoutPadrao"].includes(campo) && !CAMPOS_VERSO.includes(campo)
);

// Formulário do layout padrão da edição: os campos de layout do layout salvo
// mais o texto de exemplo (só para a prévia — não é enviado).
export function formDoLayout(layout, texto) {
  return { ...Object.fromEntries(CAMPOS_LAYOUT.map((campo) => [campo, layout[campo] ?? null])), texto };
}

export const camposDoLayout = (form) => Object.fromEntries(CAMPOS_LAYOUT.map((campo) => [campo, form[campo]]));

const TIPO_COM_VERSO = "PARTICIPACAO_EVENTO";
const QUANTIDADES_PREVIA_VERSO = [1, 2, 3, 4, 6, 8, 9, 12, 16, 20];

export function formDoModelo(modelo) {
  return Object.fromEntries(CAMPOS_MODELO.map((campo) => [campo, modelo[campo] ?? null]));
}

const OPCOES_ALINHAMENTO = [
  { valor: "ESQUERDA", rotulo: "À esquerda" },
  { valor: "CENTRO", rotulo: "Centralizado" },
  { valor: "DIREITA", rotulo: "À direita" },
  { valor: "JUSTIFICADO", rotulo: "Justificado" },
];

const OPCOES_VERTICAL = [
  { valor: "CENTRO", rotulo: "Centralizado na área" },
  { valor: "TOPO", rotulo: "Encostado no topo da área" },
];

const OPCOES_FONTE = [
  { valor: "ARCHIVO", rotulo: "Archivo (fonte do site)" },
  { valor: "TIMES", rotulo: "Times (serifada)" },
  { valor: "HELVETICA", rotulo: "Helvetica" },
];

const OPCOES_CODIGO_QR = [
  { valor: "ESQUERDA", rotulo: "À esquerda do QR" },
  { valor: "CENTRO", rotulo: "Centralizado no QR" },
  { valor: "DIREITA", rotulo: "À direita do QR" },
];

const AJUDA_CARGA = {
  PARTICIPACAO_EVENTO: "Deixe vazio para usar a carga horária total da edição (Configurações › Evento).",
  PRESENCA_ATIVIDADE: "Deixe vazio para usar a carga horária de cada atividade.",
  APRESENTACAO_TRABALHO: "Deixe vazio para usar a carga horária da atividade em que o trabalho foi apresentado.",
  AVALIADOR: "Se ficar vazio, o campo {{cargaHoraria}} sai em branco.",
  MONITOR: "Se ficar vazio, o campo {{cargaHoraria}} sai em branco.",
  ATUACAO_ATIVIDADE: "Deixe vazio para usar a carga horária de cada atividade.",
  EQUIPE_EVENTO: "A carga horária do certificado de equipe vem daqui (a de cada membro não é mais pedida).",
};

// A carta de aceite e a declaração de monitoria não têm carga horária.
const TIPOS_SEM_CARGA = ["CARTA_ACEITE", "DECLARACAO_MONITORIA"];

function marcadoresDesconhecidos(texto, marcadores) {
  const validos = new Set(marcadores.map((m) => m.chave));
  const usados = [...String(texto || "").matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]);
  return [...new Set(usados.filter((chave) => !validos.has(chave)))];
}

function Secao({ titulo, descricao, children }) {
  return (
    <section className={styles.secao}>
      <div>
        <h3 className={styles.tituloSecao}>{titulo}</h3>
        {descricao && <p className={styles.descricaoSecao}>{descricao}</p>}
      </div>
      {children}
    </section>
  );
}

export default function ModeloCertificadoForm({
  edicaoId,
  tipo,
  form,
  alterarForm,
  modeloSalvo,
  alterado,
  marcadores,
  exemplo,
  // Valores reais da edição para os marcadores de lista fechada (atividade,
  // modalidade, área, função) — ver SimulacaoPrevia.
  simulacoes = [],
  // Atividades reais da edição para a prévia do verso (participação).
  atividadesExemploVerso = [],
  // "Quem recebe" do certificado de presença, que escolhe as atividades do
  // verso e o título padrão dele.
  criterioPresenca = null,
  outrosTipos = [],
  // Layout padrão da edição da orientação deste tipo ({ ..., salvo }); sem ele
  // (ou com modoLayout) o seletor "Layout" não aparece.
  layoutPadrao = null,
  // Edita o próprio layout padrão (fundo, área do texto, tipografia, QR) em vez
  // de um modelo: sem texto, carga horária, verso nem cópia de layout; tipo é o
  // tipo de referência da orientação.
  modoLayout = false,
  aoSalvar,
  // Rotas do modelo — por padrão as de Certificados; a carta de aceite usa as
  // da tela Submissões › Carta de aceite (CartasAceitePainel.jsx) e a
  // declaração, as da aba Declaração da Monitoria.
  api = certificadosAdmin,
}) {
  const { notificar } = useToast();
  const editorRef = useRef(null);
  const pagina = paginaCertificado(tipo);
  const orientacao = pagina.retrato ? "retrato" : "paisagem";
  const documento = documentoDoTipo(tipo);
  const [erros, setErros] = useState({});
  const [salvando, setSalvando] = useState(false);
  const [gerandoPrevia, setGerandoPrevia] = useState(false);
  const [dimensoes, setDimensoes] = useState(null);
  const [origemCopia, setOrigemCopia] = useState("");
  const [escolhasSimulacao, setEscolhasSimulacao] = useState({});
  const [quantidadeVerso, setQuantidadeVerso] = useState(4);
  const temVerso = tipo === TIPO_COM_VERSO;
  const versoAtivo = temVerso && form.versoAtividades;
  const atividadesPreviaVerso = useMemo(
    () =>
      atividadesExemploVerso.length > 0
        ? Array.from({ length: quantidadeVerso }, (_, i) => atividadesExemploVerso[i % atividadesExemploVerso.length])
        : [],
    [atividadesExemploVerso, quantidadeVerso]
  );

  const gruposSimulacao = useMemo(() => gruposVisiveis(simulacoes, form.texto), [simulacoes, form.texto]);
  const simulacao = useMemo(
    () => valoresSimulados(gruposSimulacao, escolhasSimulacao),
    [gruposSimulacao, escolhasSimulacao]
  );
  const valoresPrevia = useMemo(
    () => ({
      ...exemplo,
      ...simulacao,
      cargaHoraria: form.cargaHoraria != null ? String(form.cargaHoraria) : exemplo.cargaHoraria,
    }),
    [exemplo, simulacao, form.cargaHoraria]
  );
  const desconhecidos = marcadoresDesconhecidos(form.texto, marcadores);
  const usaPadrao = !modoLayout && Boolean(layoutPadrao?.salvo && form.usarLayoutPadrao);
  // O que a prévia e a validação enxergam: com o padrão ligado, o layout dele.
  const formEfetivo = useMemo(
    () => (usaPadrao ? { ...form, ...camposDoLayout(layoutPadrao) } : form),
    [usaPadrao, form, layoutPadrao]
  );
  const avisos = form.imagemFundo && !usaPadrao ? avisosFundo(dimensoes, pagina) : [];
  const limitesQr = limitesPosicaoQr(pagina, form.tamanhoQr);

  // Personalizar parte do layout padrão atual; voltar ao padrão só liga a opção
  // (os campos próprios ficam guardados no modelo).
  function escolherLayout(padrao) {
    if (padrao) {
      alterarForm({ ...form, usarLayoutPadrao: true });
      return;
    }
    setDimensoes(null);
    alterarForm({ ...form, ...camposDoLayout(layoutPadrao), usarLayoutPadrao: false });
  }

  function alterar(campo, valor) {
    alterarForm({ ...form, [campo]: valor });
    if (erros[campo]) setErros((atual) => ({ ...atual, [campo]: undefined }));
  }

  // Aumentar o QR perto da borda direita/inferior puxa a posição pra dentro,
  // pra ele continuar inteiro na página.
  function alterarTamanhoQr(valor) {
    const limites = limitesPosicaoQr(pagina, valor);
    alterarForm({
      ...form,
      tamanhoQr: valor,
      esquerdaQr: Math.min(form.esquerdaQr, limites.esquerda),
      topoQr: Math.min(form.topoQr, limites.topo),
    });
    setErros((atual) => ({ ...atual, tamanhoQr: undefined, esquerdaQr: undefined, topoQr: undefined }));
  }

  function alterarFundo(valor) {
    setDimensoes(null);
    alterar("imagemFundo", valor);
  }

  function validar() {
    const resultado = modeloCertificadoSchema(pagina).safeParse(formEfetivo);
    if (resultado.success) {
      setErros({});
      return true;
    }
    const novos = {};
    for (const problema of resultado.error.issues) {
      const campo = problema.path[0];
      if (campo && !novos[campo]) novos[campo] = problema.message;
    }
    setErros(novos);
    notificar(resultado.error.issues[0].message, "erro");
    return false;
  }

  async function salvar() {
    if (!validar()) return;
    setSalvando(true);
    try {
      if (modoLayout) {
        const resposta = await api.salvarLayout(edicaoId, pagina.retrato ? "RETRATO" : "PAISAGEM", camposDoLayout(form));
        notificar(resposta.mensagem);
        aoSalvar(resposta.layout);
      } else {
        const resposta = await api.salvarModelo(edicaoId, tipo, form);
        notificar(resposta.mensagem);
        aoSalvar(resposta.modelo);
      }
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setSalvando(false);
    }
  }

  // Abre a aba antes da requisição — depois do await o navegador bloquearia o
  // pop-up. Sem aba (bloqueada), baixa o arquivo.
  async function previsualizarPdf() {
    if (!validar()) return;
    const janela = window.open("", "_blank");
    setGerandoPrevia(true);
    try {
      const blob = modoLayout
        ? await api.previaLayout(edicaoId, pagina.retrato ? "RETRATO" : "PAISAGEM", camposDoLayout(form))
        : await api.previa(edicaoId, tipo, {
            ...form,
            simulacao,
            ...(versoAtivo ? { quantidadeAtividadesVerso: quantidadeVerso } : {}),
          });
      if (janela) janela.location.href = URL.createObjectURL(blob);
      else salvarBlob(blob, `previa-${documento.arquivo}.pdf`);
    } catch (erro) {
      janela?.close();
      notificar(erro.message, "erro");
    } finally {
      setGerandoPrevia(false);
    }
  }

  function copiarLayout() {
    const origem = outrosTipos.find((outro) => outro.tipo === origemCopia);
    if (!origem) return;
    const copia = Object.fromEntries(CAMPOS_LAYOUT.map((campo) => [campo, origem.form[campo]]));
    setDimensoes(null);
    alterarForm({ ...form, ...copia });
    notificar(`Layout de "${origem.rotulo}" copiado. Salve para aplicar.`);
  }

  return (
    <div className={styles.gradeModelo}>
      <div className={styles.controles}>
        {!modoLayout && layoutPadrao && (
          <Secao
            titulo="Layout"
            descricao="Fundo, área do texto, tipografia e QR code. O layout padrão da edição é editado na aba Layout padrão de Certificados e vale para todos os modelos que o usam."
          >
            <CampoRadioSecao
              id={`layout-${tipo}`}
              valor={usaPadrao ? "PADRAO" : "PROPRIO"}
              onChange={(valor) => escolherLayout(valor === "PADRAO")}
              opcoes={[
                ...(layoutPadrao.salvo || usaPadrao ? [{ valor: "PADRAO", rotulo: "Usar o layout padrão da edição" }] : []),
                { valor: "PROPRIO", rotulo: "Personalizar este modelo" },
              ]}
            />
            {!layoutPadrao.salvo && (
              <p className={styles.textoApoio}>
                A edição ainda não tem um layout padrão salvo. Crie um na aba Layout padrão de Certificados para
                reaproveitá-lo aqui.
              </p>
            )}
            {usaPadrao && (
              <p className={styles.textoApoio}>
                Este modelo usa o fundo, a área do texto, a tipografia e o QR code do layout padrão. Aqui só o texto e
                a carga horária são próprios; a prévia já mostra o layout padrão.
              </p>
            )}
          </Secao>
        )}

        {!usaPadrao && (
        <Secao
          titulo="Imagem de fundo"
          descricao={
            documento.timbrado
              ? `O papel timbrado da ${documento.curto} (cabeçalho, logos, assinaturas). O texto e o QR code são desenhados por cima.`
              : "A arte do certificado (bordas, logos, assinaturas). O texto e o QR code são desenhados por cima."
          }
        >
          <CampoLogo
            id={`fundo-${tipo}`}
            rotulo="Arquivo"
            valor={form.imagemFundo}
            onChange={alterarFundo}
            dimensaoMax={Math.max(pagina.fundoRecomendado.largura, pagina.fundoRecomendado.altura)}
            tamanhoMaxArquivo={TAMANHO_MAX_FUNDO}
            textoItem="imagem"
            forcarJpeg
          />
          <div className={styles.orientacaoFundo}>
            <p>
              <strong>
                Tamanho recomendado: {pagina.fundoRecomendado.largura} × {pagina.fundoRecomendado.altura} px
              </strong>{" "}
              — A4 {orientacao} ({pagina.largura} × {pagina.altura} mm) a 300 dpi, qualidade de impressão.
            </p>
            <p>
              Mínimo: {pagina.fundoMinimo.largura} × {pagina.fundoMinimo.altura} px (150 dpi). PNG ou JPG, até 20 MB.
              Mantenha a proporção do A4 {orientacao} e deixe livre a área onde vão o texto e o QR code.
            </p>
          </div>
          {form.imagemFundo && dimensoes && (
            <p className={styles.textoApoio}>
              Imagem enviada: {dimensoes.largura} × {dimensoes.altura} px
              {avisos.length === 0 ? " — tamanho adequado." : "."}
            </p>
          )}
          {avisos.map((aviso) => (
            <p key={aviso} className={styles.aviso} role="status">
              {aviso}
            </p>
          ))}
        </Secao>
        )}

        {!modoLayout && (
        <Secao
          titulo="Texto"
          descricao={`Clique num campo dinâmico para inseri-lo onde está o cursor. Cada campo é trocado pelo dado ${documento.dado}.`}
        >
          <CampoRichText
            ref={editorRef}
            id={`texto-${tipo}`}
            rotulo={`Texto ${documento.feminino ? `da ${documento.curto}` : "do certificado"}`}
            value={form.texto}
            onChange={(valor) => alterar("texto", valor)}
            ferramentas={["negrito", "italico"]}
            erro={erros.texto}
            alto
          />
          <div>
            <h4 className={styles.rotuloLista}>Campos dinâmicos</h4>
            <ul className={estilosResultado.marcadores}>
              {marcadores.map((marcador) => (
                <li key={marcador.chave}>
                  <button
                    type="button"
                    className={estilosResultado.marcador}
                    onClick={() => editorRef.current?.inserirTexto(`{{${marcador.chave}}}`)}
                    title={`Inserir {{${marcador.chave}}}`}
                  >
                    <code>{`{{${marcador.chave}}}`}</code>
                    <span>{marcador.descricao}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {desconhecidos.length > 0 && (
            <p className={styles.aviso} role="alert">
              {desconhecidos.map((chave) => `{{${chave}}}`).join(", ")}{" "}
              {desconhecidos.length === 1 ? "não é um campo válido" : "não são campos válidos"} para{" "}
              {documento.feminino ? `a ${documento.nome}` : "este tipo de certificado"} — corrija antes de salvar.
            </p>
          )}
        </Secao>
        )}

        {!usaPadrao && (
        <>
        <Secao
          titulo="Área do texto"
          descricao={`Distância de cada borda da página até o texto, em milímetros (a página tem ${pagina.largura} × ${pagina.altura} mm). A área aparece tracejada na prévia.`}
        >
          <div className={styles.gradeCampos}>
            <CampoIntervalo
              id={`margem-superior-${tipo}`}
              rotulo="Superior"
              valor={form.margemSuperior}
              onChange={(valor) => alterar("margemSuperior", valor)}
              min={0}
              max={pagina.altura - 30}
              unidade=" mm"
              erro={erros.margemSuperior}
            />
            <CampoIntervalo
              id={`margem-inferior-${tipo}`}
              rotulo="Inferior"
              valor={form.margemInferior}
              onChange={(valor) => alterar("margemInferior", valor)}
              min={0}
              max={pagina.altura - 30}
              unidade=" mm"
              erro={erros.margemInferior}
            />
            <CampoIntervalo
              id={`margem-esquerda-${tipo}`}
              rotulo="Esquerda"
              valor={form.margemEsquerda}
              onChange={(valor) => alterar("margemEsquerda", valor)}
              min={0}
              max={pagina.largura - 37}
              unidade=" mm"
              erro={erros.margemEsquerda}
            />
            <CampoIntervalo
              id={`margem-direita-${tipo}`}
              rotulo="Direita"
              valor={form.margemDireita}
              onChange={(valor) => alterar("margemDireita", valor)}
              min={0}
              max={pagina.largura - 37}
              unidade=" mm"
              erro={erros.margemDireita}
            />
            <CampoSelecao
              id={`alinhamento-${tipo}`}
              rotulo="Alinhamento do texto"
              value={form.alinhamento}
              onChange={(evento) => alterar("alinhamento", evento.target.value)}
            >
              {OPCOES_ALINHAMENTO.map((opcao) => (
                <option key={opcao.valor} value={opcao.valor}>
                  {opcao.rotulo}
                </option>
              ))}
            </CampoSelecao>
            <CampoSelecao
              id={`vertical-${tipo}`}
              rotulo="Posição vertical"
              value={form.alinhamentoVertical}
              onChange={(evento) => alterar("alinhamentoVertical", evento.target.value)}
            >
              {OPCOES_VERTICAL.map((opcao) => (
                <option key={opcao.valor} value={opcao.valor}>
                  {opcao.rotulo}
                </option>
              ))}
            </CampoSelecao>
          </div>
        </Secao>

        <Secao
          titulo="Tipografia"
          descricao="Se o texto de alguém não couber na área, o PDF reduz a fonte automaticamente."
        >
          <div className={styles.gradeCampos}>
            <CampoSelecao
              id={`fonte-${tipo}`}
              rotulo="Fonte"
              value={form.fonte}
              onChange={(evento) => alterar("fonte", evento.target.value)}
            >
              {OPCOES_FONTE.map((opcao) => (
                <option key={opcao.valor} value={opcao.valor}>
                  {opcao.rotulo}
                </option>
              ))}
            </CampoSelecao>
            <div className={stylesCampo.grupo}>
              <label htmlFor={`cor-${tipo}`} className={stylesCampo.rotulo}>
                Cor do texto
              </label>
              <div className={styles.linhaCor}>
                <input
                  id={`cor-${tipo}`}
                  type="color"
                  className={styles.seletorCor}
                  value={form.corTexto}
                  onChange={(evento) => alterar("corTexto", evento.target.value.toUpperCase())}
                />
                <code className={styles.valorCor}>{form.corTexto}</code>
              </div>
            </div>
            <CampoIntervalo
              id={`tamanho-${tipo}`}
              rotulo="Tamanho"
              valor={form.tamanhoFonte}
              onChange={(valor) => alterar("tamanhoFonte", valor)}
              min={8}
              max={40}
              passo={0.5}
              unidade=" pt"
              erro={erros.tamanhoFonte}
            />
            <CampoIntervalo
              id={`entrelinha-${tipo}`}
              rotulo="Espaço entre linhas"
              valor={form.entrelinha}
              onChange={(valor) => alterar("entrelinha", valor)}
              min={1}
              max={2.5}
              passo={0.05}
              unidade="×"
              erro={erros.entrelinha}
            />
          </div>
        </Secao>

        <Secao
          titulo="QR code de validação"
          descricao={`Leva à página pública que confirma a autenticidade. Posição do canto superior esquerdo do QR, em milímetros a partir das bordas (a página tem ${pagina.largura} × ${pagina.altura} mm); o código de validação sai escrito embaixo, na mesma cor. O QR não tem fundo próprio: escolha uma cor que contraste bem com a imagem de fundo nesse ponto, senão a leitura pela câmera pode falhar.`}
        >
          <div className={styles.gradeCampos}>
            <CampoIntervalo
              id={`esquerda-qr-${tipo}`}
              rotulo="Distância da esquerda"
              valor={form.esquerdaQr}
              onChange={(valor) => alterar("esquerdaQr", valor)}
              min={0}
              max={limitesQr.esquerda}
              passo={0.5}
              unidade=" mm"
              erro={erros.esquerdaQr}
            />
            <CampoIntervalo
              id={`topo-qr-${tipo}`}
              rotulo="Distância do topo"
              valor={form.topoQr}
              onChange={(valor) => alterar("topoQr", valor)}
              min={0}
              max={limitesQr.topo}
              passo={0.5}
              unidade=" mm"
              erro={erros.topoQr}
            />
            <CampoIntervalo
              id={`tamanho-qr-${tipo}`}
              rotulo="Tamanho"
              valor={form.tamanhoQr}
              onChange={alterarTamanhoQr}
              min={15}
              max={60}
              unidade=" mm"
              erro={erros.tamanhoQr}
            />
            <CampoSelecao
              id={`codigo-qr-${tipo}`}
              rotulo="Código embaixo do QR"
              value={form.alinhamentoCodigoQr}
              onChange={(evento) => alterar("alinhamentoCodigoQr", evento.target.value)}
            >
              {OPCOES_CODIGO_QR.map((opcao) => (
                <option key={opcao.valor} value={opcao.valor}>
                  {opcao.rotulo}
                </option>
              ))}
            </CampoSelecao>
            <div className={stylesCampo.grupo}>
              <label htmlFor={`cor-qr-${tipo}`} className={stylesCampo.rotulo}>
                Cor do QR code
              </label>
              <div className={styles.linhaCor}>
                <input
                  id={`cor-qr-${tipo}`}
                  type="color"
                  className={styles.seletorCor}
                  value={form.corQr || "#000000"}
                  onChange={(evento) => alterar("corQr", evento.target.value.toUpperCase())}
                />
                <code className={styles.valorCor}>{form.corQr || "#000000"}</code>
              </div>
            </div>
          </div>
        </Secao>
        </>
        )}

        {!modoLayout && !TIPOS_SEM_CARGA.includes(tipo) && (
          <Secao titulo="Carga horária" descricao={AJUDA_CARGA[tipo.split(":")[0]]}>
            <div className={styles.campoCurto}>
              <CampoNumero
                id={`carga-${tipo}`}
                rotulo="Carga horária (horas)"
                value={form.cargaHoraria}
                onValueChange={(evento) => alterar("cargaHoraria", evento.value ?? null)}
                min={1}
                max={2000}
                erro={erros.cargaHoraria}
              />
            </div>
          </Secao>
        )}

        {!modoLayout && temVerso && (
          <Secao
            titulo="Verso com as atividades"
            descricao="Acrescenta ao certificado uma página com um cartão para cada atividade da pessoa — as mesmas que dão direito ao certificado de presença, conforme “Quem recebe” na aba Emitidos. Quem não tem nenhuma recebe só a frente."
          >
            <CampoCheckbox
              id={`verso-${tipo}`}
              rotulo="Incluir o verso com as atividades"
              checked={Boolean(form.versoAtividades)}
              onChange={(marcado) => alterar("versoAtividades", marcado)}
            />
            {versoAtivo && (
              <>
                <CampoTexto
                  id={`titulo-verso-${tipo}`}
                  rotulo="Título do verso"
                  value={form.tituloVerso || ""}
                  placeholder={tituloVersoPadrao(criterioPresenca)}
                  maxLength={120}
                  onChange={(evento) => alterar("tituloVerso", evento.target.value)}
                  erro={erros.tituloVerso}
                />
                <CampoLogo
                  id={`fundo-verso-${tipo}`}
                  rotulo="Imagem de fundo do verso (opcional)"
                  valor={form.imagemFundoVerso}
                  onChange={(valor) => alterar("imagemFundoVerso", valor)}
                  dimensaoMax={Math.max(pagina.fundoRecomendado.largura, pagina.fundoRecomendado.altura)}
                  tamanhoMaxArquivo={TAMANHO_MAX_FUNDO}
                  textoItem="imagem"
                  forcarJpeg
                />
                <p className={styles.textoApoio}>
                  Mesmo tamanho da frente ({pagina.fundoRecomendado.largura} × {pagina.fundoRecomendado.altura} px). Uma
                  arte mais limpa — só bordas e marca —, já que os cartões ocupam o centro da página. Sem imagem, o
                  verso sai em fundo branco.
                </p>
                <div className={styles.gradeCampos}>
                  <CampoIntervalo
                    id={`margem-verso-h-${tipo}`}
                    rotulo="Margem lateral"
                    valor={form.margemVersoHorizontal}
                    onChange={(valor) => alterar("margemVersoHorizontal", valor)}
                    min={0}
                    max={80}
                    unidade=" mm"
                    erro={erros.margemVersoHorizontal}
                  />
                  <CampoIntervalo
                    id={`margem-verso-v-${tipo}`}
                    rotulo="Margem superior e inferior"
                    valor={form.margemVersoVertical}
                    onChange={(valor) => alterar("margemVersoVertical", valor)}
                    min={0}
                    max={60}
                    unidade=" mm"
                    erro={erros.margemVersoVertical}
                  />
                  <div className={stylesCampo.grupo}>
                    <label htmlFor={`cor-verso-${tipo}`} className={stylesCampo.rotulo}>
                      Cor de destaque dos cartões
                    </label>
                    <div className={styles.linhaCor}>
                      <input
                        id={`cor-verso-${tipo}`}
                        type="color"
                        className={styles.seletorCor}
                        value={form.corDestaqueVerso || "#8A4B2A"}
                        onChange={(evento) => alterar("corDestaqueVerso", evento.target.value.toUpperCase())}
                      />
                      <code className={styles.valorCor}>{form.corDestaqueVerso || "#8A4B2A"}</code>
                    </div>
                  </div>
                </div>
                <p className={styles.textoApoio}>
                  A fonte e a cor do texto são as da frente. Os certificados já emitidos ganham o verso depois de
                  “Gerar” na aba Emitidos, que grava as atividades de cada pessoa.
                </p>
              </>
            )}
          </Secao>
        )}
      </div>

      <aside className={styles.lateral} aria-label="Prévia e ações">
        <PreviaCertificado modelo={formEfetivo} valores={valoresPrevia} pagina={pagina} aoCarregarFundo={setDimensoes} />
        <p className={styles.textoApoio}>
          Prévia aproximada
          {Object.keys(simulacao).length > 0 ? ", com os valores simulados abaixo" : ", com dados de exemplo"}. Use
          &quot;Pré-visualizar PDF&quot; para ver o arquivo final.
        </p>

        <div className={styles.acoesModelo}>
          <Botao type="button" variante="secundario" carregando={gerandoPrevia} onClick={previsualizarPdf}>
            <Eye size={18} strokeWidth={1.5} aria-hidden="true" />
            Pré-visualizar PDF
          </Botao>
          <Botao type="button" carregando={salvando} disabled={!alterado} onClick={salvar}>
            <Save size={18} strokeWidth={1.5} aria-hidden="true" />
            {modoLayout ? "Salvar layout" : "Salvar modelo"}
          </Botao>
        </div>
        <p className={styles.textoApoio}>
          {alterado
            ? "Há alterações não salvas."
            : modeloSalvo.salvo
              ? modoLayout
                ? "Layout padrão salvo."
                : "Modelo salvo."
              : modoLayout
                ? "Ainda sem layout padrão: os modelos só passam a usá-lo depois que você salvar."
              : TIPOS_LIBERADOS_COM_RESULTADO.includes(tipo)
                ? `Ainda vale o modelo padrão — as ${documento.plural} usam ele até você salvar um modelo próprio.`
                : "Este tipo ainda usa o modelo padrão — salve para poder liberar os certificados."}
        </p>

        {versoAtivo && atividadesPreviaVerso.length > 0 && (
          <PreviaVersoCertificado
            modelo={formEfetivo}
            valores={valoresPrevia}
            atividades={atividadesPreviaVerso}
            pagina={pagina}
            quantidade={quantidadeVerso}
            opcoesQuantidade={QUANTIDADES_PREVIA_VERSO}
            aoMudarQuantidade={setQuantidadeVerso}
            idQuantidade={`quantidade-verso-${tipo}`}
            tituloPadrao={tituloVersoPadrao(criterioPresenca)}
          />
        )}

        {!modoLayout && (
        <SimulacaoPrevia
          tipo={tipo}
          grupos={gruposSimulacao}
          escolhas={escolhasSimulacao}
          aoEscolher={(chave, indice) => setEscolhasSimulacao((atual) => ({ ...atual, [chave]: indice }))}
        />
        )}

        {!modoLayout && !usaPadrao && outrosTipos.length > 0 && (
          <div className={styles.copiarLayout}>
            <CampoSelecao
              id={`copiar-${tipo}`}
              rotulo={`Copiar fundo e layout de outro tipo (A4 ${orientacao})`}
              value={origemCopia}
              onChange={(evento) => setOrigemCopia(evento.target.value)}
            >
              <option value="">Escolha o tipo</option>
              {outrosTipos.map((outro) => (
                <option key={outro.tipo} value={outro.tipo}>
                  {outro.rotulo}
                </option>
              ))}
            </CampoSelecao>
            <Botao type="button" variante="secundario" disabled={!origemCopia} onClick={copiarLayout}>
              <Copy size={18} strokeWidth={1.5} aria-hidden="true" />
              Copiar
            </Botao>
          </div>
        )}
      </aside>
    </div>
  );
}
