"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Calendar, CircleAlert, CircleCheck, Info, ScanLine, Undo2, UserCheck } from "lucide-react";
import Botao from "@/components/forms/Botao";
import Avatar from "./Avatar";
import BuscaUsuario from "./BuscaUsuario";
import LeitorQrCode from "./LeitorQrCode";
import { useToast } from "./ToastProvider";
import { formatarPeriodoAtividade } from "@/lib/publico";
import { credenciamentoAdmin, ehTokenCracha, extrairTokenDoQr } from "@/lib/credenciamento";
import styles from "./LeitorCrachas.module.scss";

// A câmera continua ligada: o mesmo crachá lido de novo dentro deste intervalo
// é ignorado (a pessoa ainda está na frente da câmera).
const INTERVALO_REPETICAO = 6000;
// Quanto tempo o resultado fica na tela antes de liberar a próxima leitura.
const DURACAO_RESULTADO = { REGISTRADO: 4000, JA_REGISTRADO: 3000, ERRO: 3500, DESFEITO: 2000 };

function formatarDataHora(valor) {
  return new Date(valor).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function vibrar(padrao) {
  try {
    navigator.vibrate?.(padrao);
  } catch {
    // Sem vibração (iOS, desktop): o resultado na tela basta.
  }
}

// A escolha fica lembrada por edição: a equipe passa o dia nesta tela e o
// aparelho às vezes dorme ou volta de outra aba.
const chaveLembrada = (edicaoId) => `narrativas:leitor-crachas:${edicaoId}`;

const TITULOS = {
  evento: { REGISTRADO: "Credenciado(a)", JA_REGISTRADO: "Já estava credenciado(a)", DESFEITO: "Credenciamento desfeito" },
  atividade: { REGISTRADO: "Presença registrada", JA_REGISTRADO: "Presença já registrada", DESFEITO: "Presença removida" },
};

// Leitor de crachás da equipe (seção CREDENCIAMENTO): lê o crachá virtual do
// participante e credencia no evento ou registra a presença na atividade
// escolhida. As regras moram no backend (credenciamento.service.js,
// lerNaEquipe); aqui só há o fluxo de tela: resultado em destaque, "Desfazer"
// por alguns segundos e a busca pelo nome de reserva.
//
// A tela abre perguntando o que registrar, em dois botões grandes, e só depois
// liga a câmera: num `<select>` já preenchido com "evento", quem precisava de
// presença numa atividade e não via o campo credenciava a fila inteira no
// evento, e as duas ações dão resultado verde — o erro não aparecia. Escolhido
// o modo, ele fica num indicador fixo com "Trocar", a câmera abre sozinha e a
// escolha é lembrada; `alvoInicial` vem da URL (?modo=evento, ?modo=atividade
// ou ?atividade=<id>), que é o atalho que a equipe pode guardar no aparelho.
export default function LeitorCrachas({ edicao, atividades, alvoInicial = null }) {
  const { notificar } = useToast();
  const [alvo, setAlvo] = useState(alvoInicial === "atividade" ? null : alvoInicial);
  const [escolhendoAtividade, setEscolhendoAtividade] = useState(alvoInicial === "atividade");
  // Enquanto não se sabe se há escolha lembrada, nada do miolo é desenhado:
  // o localStorage só pode ser lido depois de montar.
  const [pronto, setPronto] = useState(Boolean(alvoInicial));
  const [sugestao, setSugestao] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [processando, setProcessando] = useState(false);
  const [desfazendo, setDesfazendo] = useState(false);
  const [registros, setRegistros] = useState(0);
  const [selecionado, setSelecionado] = useState(null);
  const ultimaLeituraRef = useRef({ texto: "", em: 0 });
  const ocupadoRef = useRef(false);

  const atividadeId = alvo && alvo !== "evento" ? alvo : "";
  const atividade = atividades.find((item) => item.id === atividadeId) || null;
  const modo = atividade ? "atividade" : "evento";
  ocupadoRef.current = processando || Boolean(resultado);

  useEffect(() => {
    if (pronto) return;
    let lembrado = null;
    try {
      lembrado = localStorage.getItem(chaveLembrada(edicao.id));
    } catch {
      // Navegador sem localStorage (modo privado antigo): abre na escolha.
    }
    if (lembrado === "evento") {
      setAlvo("evento");
    } else if (lembrado) {
      const anterior = atividades.find((item) => item.id === lembrado);
      // Só reabre direto numa atividade que ainda está acontecendo: voltar no
      // dia seguinte e registrar presença na oficina de ontem é erro caro.
      if (anterior?.janela?.aberta) setAlvo(anterior.id);
      else if (anterior) setSugestao(anterior);
    }
    setPronto(true);
  }, [pronto, edicao.id, atividades]);

  useEffect(() => {
    const duracao = resultado && DURACAO_RESULTADO[resultado.resultado];
    if (!duracao || desfazendo) return undefined;
    const temporizador = setTimeout(() => setResultado(null), duracao);
    return () => clearTimeout(temporizador);
  }, [resultado, desfazendo]);

  // Só a query muda, então history.replaceState basta — não vale recarregar o
  // server component (e perder a câmera aberta) a cada troca de modo.
  function sincronizarUrl(valor) {
    const query = valor === "evento" ? "?modo=evento" : valor ? `?atividade=${valor}` : "";
    window.history.replaceState(null, "", `${window.location.pathname}${query}`);
  }

  function escolher(valor) {
    setAlvo(valor);
    setEscolhendoAtividade(false);
    setSugestao(null);
    setResultado(null);
    ultimaLeituraRef.current = { texto: "", em: 0 };
    try {
      localStorage.setItem(chaveLembrada(edicao.id), valor);
    } catch {
      // Sem memória entre visitas; o resto segue igual.
    }
    sincronizarUrl(valor);
  }

  function trocar() {
    setAlvo(null);
    setEscolhendoAtividade(false);
    setResultado(null);
    ultimaLeituraRef.current = { texto: "", em: 0 };
    sincronizarUrl(null);
  }

  async function ler(dados) {
    setProcessando(true);
    try {
      const resposta = await credenciamentoAdmin.ler(edicao.id, { ...dados, atividadeId: atividadeId || undefined });
      setResultado({ ...resposta, dados });
      if (resposta.resultado === "REGISTRADO") {
        setRegistros((total) => total + 1);
        vibrar(80);
        notificar(resposta.mensagem);
      } else {
        vibrar([40, 60, 40]);
      }
      return true;
    } catch (falha) {
      setResultado({ resultado: "ERRO", mensagem: falha.message });
      vibrar(250);
      notificar(falha.message, "erro");
      return false;
    } finally {
      setProcessando(false);
    }
  }

  function aoLer(texto) {
    if (ocupadoRef.current) return;
    const valor = String(texto || "").trim();
    const agora = Date.now();
    const ultima = ultimaLeituraRef.current;
    if (valor === ultima.texto && agora - ultima.em < INTERVALO_REPETICAO) return;
    ultimaLeituraRef.current = { texto: valor, em: agora };

    if (!ehTokenCracha(valor)) {
      setResultado({
        resultado: "ERRO",
        mensagem: extrairTokenDoQr(valor)
          ? "Este é o QR code afixado no evento ou numa atividade, não o crachá de um participante."
          : "Este QR code não é um crachá do Narrativas.",
      });
      vibrar(250);
      return;
    }
    ler({ token: valor });
  }

  async function registrarSelecionado() {
    if (await ler({ usuarioId: selecionado.id })) setSelecionado(null);
  }

  async function desfazer() {
    const { pessoa } = resultado;
    setDesfazendo(true);
    try {
      const resposta = atividade
        ? await credenciamentoAdmin.removerPresenca(edicao.id, atividade.id, pessoa.id)
        : await credenciamentoAdmin.desfazer(edicao.id, pessoa.id);
      setRegistros((total) => Math.max(0, total - 1));
      setResultado({ resultado: "DESFEITO", pessoa, mensagem: resposta.mensagem });
      notificar(resposta.mensagem);
    } catch (falha) {
      notificar(falha.message, "erro");
    } finally {
      setDesfazendo(false);
    }
  }

  function tituloResultado() {
    if (resultado.resultado === "CONFIRMAR") return "Confirme a presença";
    if (resultado.resultado === "ERRO") return "Não foi possível";
    return TITULOS[modo][resultado.resultado];
  }

  const tom =
    resultado?.resultado === "REGISTRADO"
      ? "sucesso"
      : resultado?.resultado === "ERRO"
        ? "erro"
        : resultado?.resultado === "DESFEITO"
          ? "neutro"
          : "alerta";
  const IconeResultado = tom === "sucesso" ? CircleCheck : tom === "erro" ? CircleAlert : Info;
  const rotuloAcao = atividade ? "Registrar presença" : "Credenciar";
  const atividadesOrdenadas = [...atividades].sort(
    (a, b) => Number(Boolean(b.janela?.aberta)) - Number(Boolean(a.janela?.aberta))
  );

  return (
    <main className={styles.pagina}>
      <header className={styles.topo}>
        <Link href={`/admin/edicoes/${edicao.id}/credenciamento`} className={styles.voltar}>
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
          Credenciamento
        </Link>
        <h1 className={styles.titulo}>Leitor de crachás</h1>
        <p className={styles.apoio}>{edicao.nome}</p>
      </header>

      {pronto && !alvo && !escolhendoAtividade && (
        <section className={styles.escolha} aria-label="O que registrar">
          <h2 className={styles.escolhaTitulo}>O que você vai registrar?</h2>

          <button type="button" className={styles.opcao} onClick={() => escolher("evento")}>
            <ScanLine size={24} strokeWidth={1.5} aria-hidden="true" />
            <span className={styles.opcaoTexto}>
              <strong>Credenciar no evento</strong>
              <span className={styles.apoio}>A entrada de quem chega ao {edicao.nome}.</span>
            </span>
          </button>

          <button
            type="button"
            className={styles.opcao}
            disabled={atividades.length === 0}
            onClick={() => setEscolhendoAtividade(true)}
          >
            <Calendar size={24} strokeWidth={1.5} aria-hidden="true" />
            <span className={styles.opcaoTexto}>
              <strong>Presença em atividade</strong>
              <span className={styles.apoio}>
                {atividades.length === 0
                  ? "Nenhuma atividade desta edição exige inscrição."
                  : "A porta de uma oficina, mesa ou minicurso."}
              </span>
            </span>
          </button>

          {sugestao && (
            <p className={styles.sugestao}>
              Da última vez você estava em <strong>{sugestao.nome}</strong>, que já terminou.{" "}
              <button type="button" className={styles.linkTexto} onClick={() => escolher(sugestao.id)}>
                Usar de novo
              </button>
            </p>
          )}
        </section>
      )}

      {pronto && !alvo && escolhendoAtividade && (
        <section className={styles.escolha} aria-label="Escolha a atividade">
          <h2 className={styles.escolhaTitulo}>Em qual atividade?</h2>
          <ul className={styles.listaAtividades}>
            {atividadesOrdenadas.map((item) => (
              <li key={item.id}>
                <button type="button" className={styles.opcao} onClick={() => escolher(item.id)}>
                  <span className={styles.opcaoTexto}>
                    <strong>
                      {item.nome}
                      {item.janela?.aberta && <span className={styles.selo}>Agora</span>}
                    </strong>
                    <span className={styles.apoio}>
                      {formatarPeriodoAtividade(item.inicioAtividade, item.fimAtividade)}
                      {item.local ? ` · ${item.local}` : ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Botao type="button" variante="secundario" onClick={() => setEscolhendoAtividade(false)}>
            Voltar
          </Botao>
        </section>
      )}

      {alvo && (
        <>
          <div className={styles.modoAtual}>
            <span className={styles.opcaoTexto}>
              <strong>{atividade ? atividade.nome : "Credenciamento no evento"}</strong>
              {atividade && (
                <span className={styles.apoio}>
                  {formatarPeriodoAtividade(atividade.inicioAtividade, atividade.fimAtividade)}
                  {atividade.local ? ` · ${atividade.local}` : ""}
                </span>
              )}
            </span>
            <button type="button" className={styles.botaoTrocar} onClick={trocar}>
              Trocar
            </button>
          </div>

          {atividade && !atividade.janela?.aberta && (
            <p className={styles.avisoFora}>
              <Info size={16} strokeWidth={1.5} aria-hidden="true" />
              Esta atividade não está acontecendo agora — a equipe registra presença de qualquer forma, mas confira
              se é a atividade certa.
            </p>
          )}

          <section className={styles.leitor} aria-label="Leitura do crachá">
            {/* key: trocar de modo reinicia a câmera, que volta a abrir sozinha. */}
            <LeitorQrCode key={alvo} continuo autoIniciar rotuloIniciar="Abrir câmera" aoLer={aoLer} />
            <p className={styles.apoio}>
              {processando
                ? "Registrando..."
                : `${registros} ${registros === 1 ? "registro" : "registros"} neste aparelho desde que a página abriu.`}
            </p>
          </section>

          <section className={styles.busca} aria-label="Registrar sem crachá">
            <BuscaUsuario
              id="leitor-busca"
              rotulo="Sem crachá? Busque pelo nome, e-mail ou CPF"
              usuarioSelecionado={selecionado}
              onSelecionar={setSelecionado}
            />
            {selecionado && (
              <div>
                <Botao type="button" carregando={processando} onClick={registrarSelecionado}>
                  <UserCheck size={18} strokeWidth={1.5} aria-hidden="true" />
                  {rotuloAcao}
                </Botao>
              </div>
            )}
          </section>
        </>
      )}

      <div className={styles.areaPainel} role="status" aria-live="polite">
        {resultado && (
          <div className={`${styles.painel} ${styles[tom]}`}>
            <p className={styles.painelTitulo}>
              <IconeResultado size={22} strokeWidth={1.5} aria-hidden="true" />
              {tituloResultado()}
            </p>

            {resultado.pessoa && (
              <div className={styles.pessoa}>
                <Avatar usuario={resultado.pessoa} tamanho={64} />
                <div className={styles.pessoaTexto}>
                  <p className={styles.nome}>{resultado.pessoa.nome}</p>
                  <p className={styles.apoio}>{resultado.pessoa.documento || "Sem documento cadastrado"}</p>
                </div>
              </div>
            )}

            <p className={styles.mensagem}>
              {resultado.mensagem}
              {resultado.resultado === "JA_REGISTRADO" && resultado.registradoEm
                ? ` Desde ${formatarDataHora(resultado.registradoEm)}.`
                : ""}
            </p>

            <div className={styles.painelAcoes}>
              {resultado.resultado === "CONFIRMAR" ? (
                <>
                  <Botao type="button" variante="secundario" onClick={() => setResultado(null)}>
                    Cancelar
                  </Botao>
                  <Botao type="button" carregando={processando} onClick={() => ler({ ...resultado.dados, confirmar: true })}>
                    Registrar presença
                  </Botao>
                </>
              ) : (
                <>
                  {resultado.resultado === "REGISTRADO" && (
                    <Botao type="button" variante="secundario" carregando={desfazendo} onClick={desfazer}>
                      <Undo2 size={18} strokeWidth={1.5} aria-hidden="true" />
                      Desfazer
                    </Botao>
                  )}
                  <Botao type="button" onClick={() => setResultado(null)}>
                    Próximo
                  </Botao>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
