import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/link";

export const messages = {
  "mobile.link.connectFailed": "OpenBot no pudo conectarse. Inténtalo de nuevo.",
  "mobile.link.invite.signInTitle": "Inicia sesión para unirte a este servidor",
  "mobile.link.invite.signInDescription":
    "Escanea el código QR en OpenBot en tu equipo. Después podrás revisar la invitación.",
  "mobile.link.invite.cancel": "Cancelar invitación",
  "mobile.link.pairing.title": "Conectar este teléfono",
  "mobile.link.pairing.alreadySignedIn":
    "Ya iniciaste sesión. Cierra la sesión en Ajustes antes de conectar otra cuenta.",
  "mobile.link.pairing.description": "Continúa solo si solicitaste este enlace de conexión móvil desde tu escritorio.",
  "mobile.link.pairing.accountService":
    "Este enlace se conecta al servicio de cuentas en {origin}, no al servicio de cuentas de OpenBot.",
  "mobile.link.pairing.connect": "Conectar",
  "mobile.link.plugin.title": "Abrir página del plugin",
  "mobile.link.plugin.description": "Ver este plugin en el sitio web de OpenBot.",
  "mobile.link.plugin.openFailed": "No se pudo abrir la página del plugin.",
  "mobile.link.plugin.view": "Ver plugin",
  "mobile.link.email.title": "Abre este correo en un ordenador",
  "mobile.link.email.description":
    "La página de correo está en OpenBot en tu ordenador. También puedes abrir el correo en un navegador.",
  "mobile.link.email.browser": "Abrir en el navegador",
  "mobile.link.email.openFailed": "No se pudo abrir el correo en el navegador.",
  "mobile.link.unavailable.title": "Enlace no disponible",
  "mobile.link.unavailable.description":
    "Este enlace no es válido, ya no está disponible o no es compatible con el móvil.",
  "mobile.link.unavailable.home": "Ir al inicio",
  "mobile.link.template.signInTitle": "Inicia sesión para añadir este agente",
  "mobile.link.template.signInDescription":
    "Escanea el código QR en OpenBot en tu equipo. Después podrás revisar el agente antes de añadirlo.",
  "mobile.link.template.loading": "Cargando agente…",
  "mobile.link.template.creator": "Por {name}",
  "mobile.link.template.section.instructions": "Instrucciones",
  "mobile.link.template.section.skills": "Habilidades",
  "mobile.link.template.section.noSkills": "Sin habilidades.",
  "mobile.link.template.section.routines": "Rutinas",
  "mobile.link.template.section.noRoutines": "Sin rutinas.",
  "mobile.link.template.skill.local": "Habilidad local (solo SKILL.md)",
  "mobile.link.template.skill.marketplace": "Habilidad de Marketplace, versión {version}",
  "mobile.link.template.server.title": "Añadir al servidor",
  "mobile.link.template.server.footer": "Solo se muestran los servidores en los que eres propietario o administrador.",
  "mobile.link.template.server.updateRequired": "Actualiza OpenBot en este servidor para añadir agentes compartidos.",
  "mobile.link.template.server.none":
    "Debes ser propietario o administrador de un servidor para añadir un agente compartido.",
  "mobile.link.template.install.action": "Añadir agente",
  "mobile.link.template.install.pending": "Añadiendo…",
  "mobile.link.template.install.failed": "No se pudo añadir el agente.",
  "mobile.link.template.notFound.title": "No se encontró el agente",
  "mobile.link.template.notFound.description": "Este agente compartido no existe o su creador dejó de publicarlo.",
  "mobile.link.template.error.title": "No se pudo cargar el agente",
  "mobile.link.template.error.loadFailed": "No se pudo leer el agente compartido. Inténtalo de nuevo.",
  "mobile.link.template.error.unsupported":
    "Este servidor no puede añadir agentes compartidos. Actualiza OpenBot en el equipo que ejecuta el servidor.",
  "mobile.link.mcpInstall.signInTitle": "Inicia sesión para añadir este servidor MCP",
  "mobile.link.mcpInstall.signInDescription":
    "Escanea el código QR en OpenBot en tu ordenador. Después podrás revisar el servidor MCP antes de añadirlo.",
  "mobile.link.mcpInstall.description": "Un enlace externo pide añadir el servidor MCP {name} en {url}.",
  "mobile.link.mcpInstall.notSaved":
    "OpenBot no guarda nada hasta que revises los datos y toques Añadir en la página siguiente. Continúa solo si confías en este enlace.",
  "mobile.link.mcpInstall.server.title": "Añadir al servidor",
  "mobile.link.mcpInstall.server.footer": "Solo se muestran los servidores donde puedes gestionar servidores MCP.",
  "mobile.link.mcpInstall.server.none":
    "No puedes añadir servidores MCP en tus servidores. Pide ayuda a un propietario o administrador, o actualiza OpenBot en el servidor.",
  "mobile.link.mcpInstall.refused.title": "No se puede añadir este servidor MCP",
  "mobile.link.mcpInstall.refused.config": "Este enlace está dañado o tiene un formato que OpenBot no puede leer.",
  "mobile.link.mcpInstall.refused.name": "Este enlace no tiene un nombre de servidor válido.",
  "mobile.link.mcpInstall.refused.stdio":
    "Este enlace pide ejecutar un comando. Los enlaces solo pueden añadir servidores MCP remotos (HTTP). Para añadir un comando, añade el servidor a mano en los ajustes del servidor.",
  "mobile.link.mcpInstall.refused.transport":
    "Este enlace usa el transporte SSE. Los enlaces solo pueden añadir servidores MCP que usan Streamable HTTP.",
  "mobile.link.mcpInstall.refused.credentials":
    "Este enlace contiene cabeceras o valores de entorno, por ejemplo claves. OpenBot no los toma de un enlace. Añade el servidor a mano.",
  "mobile.link.mcpInstall.refused.url": "Este enlace no tiene una dirección de servidor http o https válida.",
} as const satisfies PartialTranslation<typeof source>;
