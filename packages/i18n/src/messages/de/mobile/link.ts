import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/link";

export const messages = {
  "mobile.link.connectFailed": "OpenBot konnte keine Verbindung herstellen. Versuche es erneut.",
  "mobile.link.invite.signInTitle": "Melde dich an, um diesem Server beizutreten",
  "mobile.link.invite.signInDescription":
    "Scanne den QR-Code in OpenBot auf deinem Computer. Danach kannst du die Einladung prüfen.",
  "mobile.link.invite.cancel": "Einladung abbrechen",
  "mobile.link.pairing.title": "Dieses Telefon verbinden",
  "mobile.link.pairing.alreadySignedIn":
    "Du bist bereits angemeldet. Melde dich in den Einstellungen ab, bevor du ein anderes Konto verbindest.",
  "mobile.link.pairing.description":
    "Fahre nur fort, wenn du diesen Link für die Mobilverbindung auf deinem Desktop angefordert hast.",
  "mobile.link.pairing.accountService":
    "Dieser Link verbindet mit dem Kontodienst unter {origin}, nicht mit dem OpenBot-Kontodienst.",
  "mobile.link.pairing.connect": "Verbinden",
  "mobile.link.plugin.title": "Plugin-Seite öffnen",
  "mobile.link.plugin.description": "Sieh dir dieses Plugin auf der OpenBot-Website an.",
  "mobile.link.plugin.openFailed": "Die Plugin-Seite konnte nicht geöffnet werden.",
  "mobile.link.plugin.view": "Plugin ansehen",
  "mobile.link.email.title": "Diese E-Mail am Computer öffnen",
  "mobile.link.email.description":
    "Die E-Mail-Seite ist in OpenBot auf deinem Computer. Du kannst die E-Mail auch im Browser öffnen.",
  "mobile.link.email.browser": "Im Browser öffnen",
  "mobile.link.email.openFailed": "Die E-Mail konnte nicht im Browser geöffnet werden.",
  "mobile.link.unavailable.title": "Link nicht verfügbar",
  "mobile.link.unavailable.description":
    "Dieser Link ist ungültig, nicht mehr verfügbar oder wird auf Mobilgeräten nicht unterstützt.",
  "mobile.link.unavailable.home": "Zur Startseite",
  "mobile.link.template.signInTitle": "Melde dich an, um diesen Agenten hinzuzufügen",
  "mobile.link.template.signInDescription":
    "Scanne den QR-Code in OpenBot auf deinem Computer. Danach kannst du den Agenten prüfen, bevor du ihn hinzufügst.",
  "mobile.link.template.loading": "Agent wird geladen…",
  "mobile.link.template.creator": "Von {name}",
  "mobile.link.template.section.instructions": "Anweisungen",
  "mobile.link.template.section.skills": "Fähigkeiten",
  "mobile.link.template.section.noSkills": "Keine Fähigkeiten.",
  "mobile.link.template.section.routines": "Routinen",
  "mobile.link.template.section.noRoutines": "Keine Routinen.",
  "mobile.link.template.skill.local": "Lokale Fähigkeit (nur SKILL.md)",
  "mobile.link.template.skill.marketplace": "Fähigkeit aus dem Marketplace, Version {version}",
  "mobile.link.template.server.title": "Zum Server hinzufügen",
  "mobile.link.template.server.footer":
    "Nur Server, auf denen du Eigentümer oder Administrator bist, werden aufgeführt.",
  "mobile.link.template.server.updateRequired":
    "Aktualisiere OpenBot auf diesem Server, um geteilte Agenten hinzuzufügen.",
  "mobile.link.template.server.none":
    "Du musst Eigentümer oder Administrator eines Servers sein, um einen geteilten Agenten hinzuzufügen.",
  "mobile.link.template.install.action": "Agenten hinzufügen",
  "mobile.link.template.install.pending": "Wird hinzugefügt…",
  "mobile.link.template.install.failed": "Der Agent konnte nicht hinzugefügt werden.",
  "mobile.link.template.notFound.title": "Agent nicht gefunden",
  "mobile.link.template.notFound.description":
    "Dieser geteilte Agent existiert nicht, oder sein Ersteller hat die Veröffentlichung zurückgezogen.",
  "mobile.link.template.error.title": "Der Agent konnte nicht geladen werden",
  "mobile.link.template.error.loadFailed": "Der geteilte Agent konnte nicht gelesen werden. Versuche es erneut.",
  "mobile.link.template.error.unsupported":
    "Dieser Server kann keine geteilten Agenten hinzufügen. Aktualisiere OpenBot auf dem Computer, auf dem der Server läuft.",
  "mobile.link.mcpInstall.signInTitle": "Melde dich an, um diesen MCP-Server hinzuzufügen",
  "mobile.link.mcpInstall.signInDescription":
    "Scanne den QR-Code in OpenBot auf deinem Computer. Dann kannst du den MCP-Server prüfen, bevor du ihn hinzufügst.",
  "mobile.link.mcpInstall.description": "Ein externer Link möchte den MCP-Server {name} unter {url} hinzufügen.",
  "mobile.link.mcpInstall.notSaved":
    "OpenBot speichert nichts, bis du die Angaben prüfst und auf der nächsten Seite auf Hinzufügen tippst. Fahre nur fort, wenn du diesem Link vertraust.",
  "mobile.link.mcpInstall.server.title": "Zum Server hinzufügen",
  "mobile.link.mcpInstall.server.footer": "Nur Server, auf denen du MCP-Server verwalten kannst, werden angezeigt.",
  "mobile.link.mcpInstall.server.none":
    "Du kannst auf deinen Servern keine MCP-Server hinzufügen. Frage einen Eigentümer oder Admin, oder aktualisiere OpenBot auf dem Server.",
  "mobile.link.mcpInstall.refused.title": "MCP-Server kann nicht hinzugefügt werden",
  "mobile.link.mcpInstall.refused.config":
    "Dieser Link ist beschädigt oder hat ein Format, das OpenBot nicht lesen kann.",
  "mobile.link.mcpInstall.refused.name": "Dieser Link hat keinen gültigen Servernamen.",
  "mobile.link.mcpInstall.refused.stdio":
    "Dieser Link möchte einen Befehl ausführen. Links können nur entfernte (HTTP-)MCP-Server hinzufügen. Füge einen Befehl manuell in den Servereinstellungen hinzu.",
  "mobile.link.mcpInstall.refused.transport":
    "Dieser Link nutzt den SSE-Transport. Links können nur MCP-Server mit Streamable HTTP hinzufügen.",
  "mobile.link.mcpInstall.refused.credentials":
    "Dieser Link enthält Header oder Umgebungswerte, zum Beispiel Schlüssel. OpenBot übernimmt sie nicht aus einem Link. Füge den Server manuell hinzu.",
  "mobile.link.mcpInstall.refused.url": "Dieser Link hat keine gültige http- oder https-Serveradresse.",
} as const satisfies PartialTranslation<typeof source>;
