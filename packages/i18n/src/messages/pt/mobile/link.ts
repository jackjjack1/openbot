import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/link";

export const messages = {
  "mobile.link.connectFailed": "O OpenBot não conseguiu conectar. Tente de novo.",
  "mobile.link.invite.signInTitle": "Entre para participar deste servidor",
  "mobile.link.invite.signInDescription":
    "Leia o código QR no OpenBot do seu computador. Depois você poderá revisar o convite.",
  "mobile.link.invite.cancel": "Cancelar o convite",
  "mobile.link.pairing.title": "Conectar o celular",
  "mobile.link.pairing.alreadySignedIn":
    "Você já está conectado. Saia da conta em Configurações antes de conectar outra.",
  "mobile.link.pairing.description": "Continue só se você pediu este link do Conectar celular no seu computador.",
  "mobile.link.pairing.accountService":
    "Este link se conecta ao serviço de contas em {origin}, não ao serviço de contas do OpenBot.",
  "mobile.link.pairing.connect": "Conectar",
  "mobile.link.plugin.title": "Abrir a página do plugin",
  "mobile.link.plugin.description": "Abra este plugin no site do OpenBot.",
  "mobile.link.plugin.openFailed": "Falha ao abrir a página do plugin.",
  "mobile.link.plugin.view": "Exibir plugin",
  "mobile.link.email.title": "Abra este e-mail em um computador",
  "mobile.link.email.description":
    "A página de e-mail fica no OpenBot do seu computador. Você também pode abrir o e-mail em um navegador.",
  "mobile.link.email.browser": "Abrir no navegador",
  "mobile.link.email.openFailed": "Não foi possível abrir o e-mail no navegador.",
  "mobile.link.unavailable.title": "Link não disponível",
  "mobile.link.unavailable.description":
    "Este link é inválido, não está mais disponível ou não é compatível com o celular.",
  "mobile.link.unavailable.home": "Ir para o início",
  "mobile.link.template.signInTitle": "Entre para adicionar este agente",
  "mobile.link.template.signInDescription":
    "Leia o código QR no OpenBot do seu computador. Depois você poderá revisar o agente antes de adicioná-lo.",
  "mobile.link.template.loading": "Carregando o agente…",
  "mobile.link.template.creator": "Criado por {name}",
  "mobile.link.template.section.instructions": "Instruções",
  "mobile.link.template.section.skills": "Habilidades",
  "mobile.link.template.section.noSkills": "Sem habilidades.",
  "mobile.link.template.section.routines": "Rotinas",
  "mobile.link.template.section.noRoutines": "Sem rotinas.",
  "mobile.link.template.skill.local": "Habilidade local (apenas SKILL.md)",
  "mobile.link.template.skill.marketplace": "Habilidade da loja, versão {version}",
  "mobile.link.template.server.title": "Incluir no servidor",
  "mobile.link.template.server.footer": "Só aparecem os servidores em que você é proprietário ou administrador.",
  "mobile.link.template.server.updateRequired":
    "Para adicionar agentes compartilhados, atualize o OpenBot neste servidor.",
  "mobile.link.template.server.none":
    "Só proprietários e administradores de um servidor podem adicionar um agente compartilhado.",
  "mobile.link.template.install.action": "Incluir agente",
  "mobile.link.template.install.pending": "Incluindo…",
  "mobile.link.template.install.failed": "Falha ao adicionar o agente.",
  "mobile.link.template.notFound.title": "Agente não localizado",
  "mobile.link.template.notFound.description": "Este agente compartilhado não existe, ou o criador dele o despublicou.",
  "mobile.link.template.error.title": "Falha ao carregar o agente",
  "mobile.link.template.error.loadFailed": "Não foi possível ler o agente compartilhado. Tente de novo.",
  "mobile.link.template.error.unsupported":
    "Este servidor não aceita agentes compartilhados. Atualize o OpenBot no computador que roda o servidor.",
  "mobile.link.mcpInstall.signInTitle": "Entre para adicionar este servidor MCP",
  "mobile.link.mcpInstall.signInDescription":
    "Leia o código QR no OpenBot no seu computador. Depois você pode revisar o servidor MCP antes de adicioná-lo.",
  "mobile.link.mcpInstall.description": "Um link externo pede para adicionar o servidor MCP {name} em {url}.",
  "mobile.link.mcpInstall.notSaved":
    "O OpenBot não salva nada até você conferir os dados e tocar em Adicionar na próxima página. Continue só se confiar neste link.",
  "mobile.link.mcpInstall.server.title": "Adicionar ao servidor",
  "mobile.link.mcpInstall.server.footer": "Só aparecem servidores em que você pode gerenciar servidores MCP.",
  "mobile.link.mcpInstall.server.none":
    "Você não pode adicionar servidores MCP nos seus servidores. Peça a um proprietário ou admin, ou atualize o OpenBot no servidor.",
  "mobile.link.mcpInstall.refused.title": "Não é possível adicionar este servidor MCP",
  "mobile.link.mcpInstall.refused.config":
    "Este link está danificado ou tem um formato que o OpenBot não consegue ler.",
  "mobile.link.mcpInstall.refused.name": "Este link não tem um nome de servidor válido.",
  "mobile.link.mcpInstall.refused.stdio":
    "Este link pede para executar um comando. Links só podem adicionar servidores MCP remotos (HTTP). Para adicionar um comando, adicione o servidor manualmente nas configurações do servidor.",
  "mobile.link.mcpInstall.refused.transport":
    "Este link usa o transporte SSE. Links só podem adicionar servidores MCP que usam Streamable HTTP.",
  "mobile.link.mcpInstall.refused.credentials":
    "Este link contém cabeçalhos ou valores de ambiente, por exemplo chaves. O OpenBot não os aceita de um link. Adicione o servidor manualmente.",
  "mobile.link.mcpInstall.refused.url": "Este link não tem um endereço de servidor http ou https válido.",
} as const satisfies PartialTranslation<typeof source>;
