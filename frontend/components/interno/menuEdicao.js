// Fonte única do menu da edição (NavegacaoEdicao, na Sidebar) e do índice da
// home do admin (/admin/edicoes/[id]): os dois tinham de listar as mesmas
// telas, com as mesmas permissões, e um item novo num lugar só sairia faltando
// no outro. `montarGrupos` descreve a árvore e `filtrarPorPermissao` tira o que
// a conta não pode abrir (seções de ORGANIZADOR/monitor, itens só de ADMIN).
import {
  Handshake,
  Home,
  Users,
  Mail,
  ClipboardList,
  Globe,
  Info,
  LayoutGrid,
  Layers,
  CalendarRange,
  Newspaper,
  Building2,
  HandHeart,
  HandCoins,
  MapPin,
  Palette,
  CalendarDays,
  FileText,
  Inbox,
  UserPlus,
  CheckSquare,
  ListChecks,
  FileCheck,
  Presentation,
  BookOpen,
  QrCode,
  Award,
  Settings,
  Tags,
  Contact,
  UserCheck,
  CalendarCheck,
  Landmark,
  Users2,
} from "lucide-react";
import { temPapel, temPermissaoSecao } from "@/lib/permissoes";

export function montarGrupos(base) {
  return [
    {
      titulo: "Gestão",
      itens: [
        { href: base, rotulo: "Início", Icone: Home },
        {
          href: `${base}/participantes`,
          rotulo: "Usuários e Participantes",
          Icone: Users,
          secao: "PARTICIPANTES",
        },
        { href: `${base}/emails`, rotulo: "E-mails", Icone: Mail, apenasAdmin: true },
      ],
    },
    {
      titulo: "Pré-evento",
      itens: [
        { href: `${base}/atividades`, rotulo: "Atividades", Icone: ClipboardList, secao: "ATIVIDADES" },
        {
          href: `${base}/grupos-conteudo`,
          rotulo: "Comissões e Programas",
          Icone: Landmark,
          secao: "GRUPOS_CONTEUDO",
        },
        {
          rotulo: "Página do evento",
          Icone: Globe,
          subitens: [
            { href: `${base}/pagina/hero`, rotulo: "Hero + Navbar", Icone: Globe, secao: "PAGINA_EVENTO" },
            {
              href: `${base}/pagina/apresentacao`,
              rotulo: "Apresentação",
              Icone: Info,
              secao: "PAGINA_APRESENTACAO",
            },
            {
              href: `${base}/pagina/modalidades`,
              rotulo: "Modalidades",
              Icone: LayoutGrid,
              secao: "PAGINA_MODALIDADES",
            },
            {
              href: `${base}/pagina/agenda`,
              rotulo: "Agenda/Programação",
              Icone: CalendarRange,
              secao: "PAGINA_AGENDA",
            },
            {
              href: `${base}/pagina/publicacoes`,
              rotulo: "Publicações",
              Icone: Newspaper,
              secao: "PAGINA_PUBLICACOES",
            },
            {
              href: `${base}/pagina/comissoes`,
              rotulo: "Comissões e Programas",
              Icone: Users2,
              secao: "PAGINA_COMISSOES",
            },
            {
              href: `${base}/pagina/realizadores`,
              rotulo: "Realizadores",
              Icone: Building2,
              secao: "PAGINA_REALIZADORES",
            },
            {
              href: `${base}/pagina/apoio`,
              rotulo: "Apoio",
              Icone: HandHeart,
              secao: "PAGINA_APOIO",
            },
            {
              href: `${base}/pagina/contribuicao`,
              rotulo: "Contribuição",
              Icone: HandCoins,
              secao: "PAGINA_CONTRIBUICAO",
            },
            {
              href: `${base}/pagina/localizacao`,
              rotulo: "Localização",
              Icone: MapPin,
              secao: "PAGINA_LOCALIZACAO",
            },
            {
              href: `${base}/pagina/atividades`,
              rotulo: "Atividades",
              Icone: Palette,
              secao: "PAGINA_ATIVIDADES",
            },
          ],
        },
        { href: `${base}/programacao`, rotulo: "Programação", Icone: CalendarDays, secao: "PROGRAMACAO" },
        {
          rotulo: "Submissões",
          Icone: FileText,
          subitens: [
            {
              href: `${base}/modalidades-submissao`,
              rotulo: "Modalidades de submissão",
              Icone: Layers,
              secao: "SUBMISSOES_MODALIDADES",
            },
            {
              href: `${base}/submissoes/recebimento`,
              rotulo: "Recebimento",
              Icone: Inbox,
              secao: "SUBMISSOES_RECEBIMENTO",
            },
            {
              href: `${base}/submissoes/coautores`,
              rotulo: "Coautores",
              Icone: UserPlus,
              secao: "SUBMISSOES_RECEBIMENTO",
            },
            {
              href: `${base}/submissoes/avaliacao`,
              rotulo: "Avaliação",
              Icone: CheckSquare,
              secao: "SUBMISSOES_AVALIACAO",
            },
            {
              href: `${base}/submissoes/resultado`,
              rotulo: "Resultado",
              Icone: ListChecks,
              secao: "SUBMISSOES_RESULTADO",
            },
            {
              href: `${base}/submissoes/carta-aceite`,
              rotulo: "Carta de aceite",
              Icone: FileCheck,
              secao: "SUBMISSOES_RESULTADO",
            },
            {
              href: `${base}/submissoes/apresentacao`,
              rotulo: "Apresentação",
              Icone: Presentation,
              secao: "SUBMISSOES_APRESENTACAO",
            },
            {
              href: `${base}/submissoes/publicacao`,
              rotulo: "Publicação",
              Icone: BookOpen,
              secao: "SUBMISSOES_PUBLICACAO",
            },
          ],
        },
      ],
    },
    {
      titulo: "Inscrições",
      itens: [
        { href: `${base}/inscricoes`, rotulo: "Inscrições gerais", Icone: UserCheck, secao: "INSCRICOES_GERAIS" },
        {
          href: `${base}/inscricoes/atividades`,
          rotulo: "Inscrições em atividades",
          Icone: CalendarCheck,
          secao: "INSCRICOES_ATIVIDADES",
        },
        { href: `${base}/monitoria`, rotulo: "Monitoria", Icone: Handshake, secao: "MONITORIA" },
      ],
    },
    {
      titulo: "Evento",
      itens: [
        { href: `${base}/credenciamento`, rotulo: "Credenciamento", Icone: QrCode, secao: "CREDENCIAMENTO" },
      ],
    },
    {
      titulo: "Pós-evento",
      itens: [
        { href: `${base}/certificados`, rotulo: "Certificados", Icone: Award, secao: "CERTIFICADOS" },
      ],
    },
    {
      titulo: "Configurações",
      itens: [
        { href: `${base}/evento`, rotulo: "Evento", Icone: Settings, secao: "CONFIGURACOES_EVENTO" },
        { href: `${base}/tipos-atividade`, rotulo: "Tipos de atividade", Icone: Tags, secao: "TIPOS_ATIVIDADE" },
        {
          href: `${base}/tipos-participacao`,
          rotulo: "Tipos de participação",
          Icone: Contact,
          secao: "TIPOS_PARTICIPACAO",
        },
        {
          href: `${base}/tipos-ponto-interesse`,
          rotulo: "Tipos de ponto de referência",
          Icone: MapPin,
          secao: "TIPOS_PONTO_INTERESSE",
        },
      ],
    },
  ];
}

export function filtrarPorPermissao(grupos, usuario) {
  return grupos
    .map((grupo) => {
      const itens = grupo.itens
        .map((item) => {
          if (item.subitens) {
            const subitens = item.subitens.filter(
              (sub) => !sub.secao || temPermissaoSecao(usuario, sub.secao)
            );
            return subitens.length > 0 ? { ...item, subitens } : null;
          }
          if (item.apenasAdmin) return temPapel(usuario, "ADMIN") ? item : null;
          return !item.secao || temPermissaoSecao(usuario, item.secao) ? item : null;
        })
        .filter(Boolean);
      return { ...grupo, itens };
    })
    .filter((grupo) => grupo.itens.length > 0);
}
