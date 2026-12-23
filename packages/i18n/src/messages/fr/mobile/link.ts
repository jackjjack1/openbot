import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/link";

export const messages = {
  "mobile.link.connectFailed": "OpenBot n’a pas pu se connecter. Réessayez.",
  "mobile.link.invite.signInTitle": "Connectez-vous pour rejoindre ce serveur",
  "mobile.link.invite.signInDescription":
    "Scannez le code QR dans OpenBot sur votre ordinateur. Vous pourrez ensuite examiner l’invitation.",
  "mobile.link.invite.cancel": "Annuler l’invitation",
  "mobile.link.pairing.title": "Connecter ce téléphone",
  "mobile.link.pairing.alreadySignedIn":
    "Vous êtes déjà connecté. Déconnectez-vous dans Réglages avant de connecter un autre compte.",
  "mobile.link.pairing.description":
    "Continuez uniquement si vous avez demandé ce lien Mobile Connect depuis votre ordinateur.",
  "mobile.link.pairing.accountService":
    "Ce lien se connecte au service de comptes à l’adresse {origin}, et non au service de comptes OpenBot.",
  "mobile.link.pairing.connect": "Connecter",
  "mobile.link.plugin.title": "Ouvrir la page du plugin",
  "mobile.link.plugin.description": "Consultez ce plugin sur le site web d’OpenBot.",
  "mobile.link.plugin.openFailed": "Impossible d’ouvrir la page du plugin.",
  "mobile.link.plugin.view": "Voir le plugin",
  "mobile.link.email.title": "Ouvrir cet e-mail sur un ordinateur",
  "mobile.link.email.description":
    "La page E-mail est dans OpenBot sur votre ordinateur. Vous pouvez aussi ouvrir l’e-mail dans un navigateur.",
  "mobile.link.email.browser": "Ouvrir dans le navigateur",
  "mobile.link.email.openFailed": "Impossible d’ouvrir l’e-mail dans le navigateur.",
  "mobile.link.unavailable.title": "Lien indisponible",
  "mobile.link.unavailable.description":
    "Ce lien n’est pas valide, n’est plus disponible ou n’est pas pris en charge sur mobile.",
  "mobile.link.unavailable.home": "Aller à l’accueil",
  "mobile.link.template.signInTitle": "Connectez-vous pour ajouter cet agent",
  "mobile.link.template.signInDescription":
    "Scannez le code QR dans OpenBot sur votre ordinateur. Vous pourrez ensuite examiner l’agent avant de l’ajouter.",
  "mobile.link.template.loading": "Chargement de l’agent…",
  "mobile.link.template.creator": "Par {name}",
  "mobile.link.template.section.instructions": "Instructions",
  "mobile.link.template.section.skills": "Compétences",
  "mobile.link.template.section.noSkills": "Aucune compétence.",
  "mobile.link.template.section.routines": "Routines",
  "mobile.link.template.section.noRoutines": "Aucune routine.",
  "mobile.link.template.skill.local": "Compétence locale (SKILL.md uniquement)",
  "mobile.link.template.skill.marketplace": "Compétence de la Marketplace, version {version}",
  "mobile.link.template.server.title": "Ajouter au serveur",
  "mobile.link.template.server.footer": "Seuls les serveurs dont vous êtes propriétaire ou administrateur sont listés.",
  "mobile.link.template.server.updateRequired":
    "Mettez à jour OpenBot sur ce serveur pour ajouter des agents partagés.",
  "mobile.link.template.server.none":
    "Vous devez être propriétaire ou administrateur d’un serveur pour ajouter un agent partagé.",
  "mobile.link.template.install.action": "Ajouter l’agent",
  "mobile.link.template.install.pending": "Ajout…",
  "mobile.link.template.install.failed": "Impossible d’ajouter l’agent.",
  "mobile.link.template.notFound.title": "Agent introuvable",
  "mobile.link.template.notFound.description":
    "Cet agent partagé n’existe pas, ou son créateur a annulé sa publication.",
  "mobile.link.template.error.title": "Impossible de charger l’agent",
  "mobile.link.template.error.loadFailed": "Impossible de lire l’agent partagé. Réessayez.",
  "mobile.link.template.error.unsupported":
    "Ce serveur ne peut pas ajouter d’agents partagés. Mettez à jour OpenBot sur l’ordinateur qui exécute le serveur.",
  "mobile.link.mcpInstall.signInTitle": "Connectez-vous pour ajouter ce serveur MCP",
  "mobile.link.mcpInstall.signInDescription":
    "Scannez le code QR dans OpenBot sur votre ordinateur. Vous pourrez ensuite vérifier le serveur MCP avant de l’ajouter.",
  "mobile.link.mcpInstall.description": "Un lien externe demande d’ajouter le serveur MCP {name} à l’adresse {url}.",
  "mobile.link.mcpInstall.notSaved":
    "OpenBot n’enregistre rien tant que vous n’avez pas vérifié les informations et touché Ajouter sur la page suivante. Continuez seulement si vous faites confiance à ce lien.",
  "mobile.link.mcpInstall.server.title": "Ajouter au serveur",
  "mobile.link.mcpInstall.server.footer": "Seuls les serveurs où vous pouvez gérer les serveurs MCP sont listés.",
  "mobile.link.mcpInstall.server.none":
    "Vous ne pouvez pas ajouter de serveurs MCP sur vos serveurs. Demandez à un propriétaire ou un admin, ou mettez à jour OpenBot sur le serveur.",
  "mobile.link.mcpInstall.refused.title": "Impossible d’ajouter ce serveur MCP",
  "mobile.link.mcpInstall.refused.config": "Ce lien est endommagé ou a un format qu’OpenBot ne peut pas lire.",
  "mobile.link.mcpInstall.refused.name": "Ce lien n’a pas de nom de serveur valide.",
  "mobile.link.mcpInstall.refused.stdio":
    "Ce lien demande d’exécuter une commande. Les liens peuvent seulement ajouter des serveurs MCP distants (HTTP). Pour une commande, ajoutez le serveur à la main dans les réglages du serveur.",
  "mobile.link.mcpInstall.refused.transport":
    "Ce lien utilise le transport SSE. Les liens peuvent seulement ajouter des serveurs MCP qui utilisent Streamable HTTP.",
  "mobile.link.mcpInstall.refused.credentials":
    "Ce lien contient des en-têtes ou des valeurs d’environnement, par exemple des clés. OpenBot ne les prend pas d’un lien. Ajoutez le serveur à la main.",
  "mobile.link.mcpInstall.refused.url": "Ce lien n’a pas d’adresse de serveur http ou https valide.",
} as const satisfies PartialTranslation<typeof source>;
