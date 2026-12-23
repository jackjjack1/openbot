import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.publicAddressUnavailable": "L’adresse HTTPS publique n’est pas prête. Réessayez dans une minute.",
  "error.mcp.linkOwner":
    "Impossible de lier ces serveurs. Vérifiez que les deux sont publiés sur le même compte propriétaire.",
  "error.mcp.linkCheckFailed": "OpenBot n’a pas pu vérifier les comptes des serveurs. Réessayez plus tard.",
  "error.mcp.linkCallNotSent":
    "L’appel n’a pas été exécuté, car ce serveur n’a pas pu se connecter au serveur lié. Vous pouvez réessayer sans risque. Si le problème persiste, vérifiez que l’autre serveur est en ligne et toujours lié dans « Server links ».",
  "error.mcp.linkCallUnconfirmed":
    "La réponse du serveur lié n’est pas arrivée. L’action est peut-être terminée. Vérifiez d’abord son résultat. Si elle n’a pas été exécutée, répétez l’appel avec le même requestId.",
  "error.mcp.linkCallUnlinked":
    "L’appel n’a pas été exécuté, car l’autre serveur n’est plus lié à ce serveur. Une personne peut réactiver le lien dans « Server links ».",
  "error.mcp.linkDataTooLarge":
    "La requête ou sa réponse est trop volumineuse pour un lien entre serveurs. Envoyez ou lisez moins de données par appel. Si l’appel fait une modification, vérifiez d’abord son résultat.",
  "error.mcp.redirectByName": "Cette adresse n’est pas accessible par un nom.",
  "error.mcp.redirectNotSignIn": "Cette adresse ne fait pas partie d’une connexion.",
  "error.mcp.redirectRefused": "La connexion a été refusée. Revenez à OpenBot, puis réessayez.",
  "error.mcp.redirectNoSignIn": "Cette connexion n’est plus active. Revenez dans OpenBot et relancez la connexion.",
  "error.mcp.redirectNotWaiting":
    "OpenBot sur cet ordinateur n’attend pas cette connexion. Si vous l’avez lancée dans l’application web OpenBot, dans l’application mobile ou sur un autre ordinateur, copiez l’adresse complète de cette page depuis la barre d’adresse et collez-la dans la fenêtre de connexion de cet appareil. Si vous l’avez lancée sur cet ordinateur, revenez dans OpenBot et relancez la connexion.",
  "error.mcp.redirectSignedIn": "OpenBot est connecté. Vous pouvez fermer cette fenêtre.",
  "error.mcp.redirectNotSaved": "La connexion n’a pas abouti. Revenez dans OpenBot pour en voir la raison.",
  "error.mcp.signInFileUnreadable": "Impossible de lire le fichier de connexion MCP.",
  "error.mcp.signInFileTooLarge": "Le fichier de connexion MCP est trop volumineux.",
  "error.mcp.unsupported": "Ce serveur ne prend pas en charge les serveurs MCP.",
  "error.mcp.signInOnHost": "La connexion à un serveur MCP ne fonctionne que dans OpenBot sur l’ordinateur hôte.",
  "error.mcp.signInPageOnServer":
    "Cette page de connexion s’ouvre uniquement sur le serveur. Demandez à un propriétaire ou à un administrateur du serveur de se connecter.",
  "error.mcp.signInPageOnServerSwitch":
    "Cette page de connexion s’ouvre uniquement sur le serveur. Passez à ce serveur, puis choisissez à nouveau Se connecter.",
  "error.mcp.signInAppUnsupported":
    "Ce serveur ne prend pas en charge les apps de connexion. Mettez à jour OpenBot sur l’hôte.",
  "error.mcp.redirectRelayed": "OpenBot a envoyé la connexion au serveur. Vous pouvez fermer cette fenêtre.",
  "error.mcp.relayEnded": "Cette connexion est terminée. Relancez-la.",
  "error.mcp.signInLinkNotReady": "La page de connexion n’est pas encore ouverte. Réessayez dans un instant.",
  "error.mcp.relayNoState":
    "La page de connexion du serveur ne protège pas son adresse de retour : OpenBot ne l’ouvre donc pas sur cet ordinateur.",
  "error.mcp.relayAddressInvalid":
    "Ce n’est pas l’adresse de fin de cette connexion. Copiez l’adresse complète depuis le navigateur.",
} as const satisfies PartialTranslation<typeof source>;
