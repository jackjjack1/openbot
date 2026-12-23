import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.publicAddressUnavailable": "La dirección HTTPS pública no está lista. Inténtalo de nuevo en un minuto.",
  "error.mcp.linkOwner":
    "No se pueden vincular estos servidores. Comprueba que ambos estén publicados en la misma cuenta de propietario.",
  "error.mcp.linkCheckFailed":
    "OpenBot no pudo verificar las cuentas de los servidores. Vuelve a intentarlo más tarde.",
  "error.mcp.linkCallNotSent":
    "La llamada no se ejecutó porque este servidor no pudo conectarse con el servidor enlazado. Puedes volver a intentarlo sin riesgo. Si el problema continúa, comprueba que el otro servidor esté en línea y que siga enlazado en «Server links».",
  "error.mcp.linkCallUnconfirmed":
    "La respuesta del servidor enlazado no llegó. Es posible que la acción se haya completado. Comprueba primero el resultado. Si no se ejecutó, repite la llamada con el mismo requestId.",
  "error.mcp.linkCallUnlinked":
    "La llamada no se ejecutó porque el otro servidor ya no está enlazado con este servidor. Una persona puede volver a activar el enlace en «Server links».",
  "error.mcp.linkDataTooLarge":
    "La solicitud o su respuesta es demasiado grande para un enlace entre servidores. Envía o lee menos datos en cada llamada. Si la llamada hace un cambio, comprueba primero el resultado.",
  "error.mcp.redirectByName": "No se puede acceder a esta dirección por nombre.",
  "error.mcp.redirectNotSignIn": "Esta dirección no forma parte de un inicio de sesión.",
  "error.mcp.redirectRefused": "Se rechazó el inicio de sesión. Vuelve a OpenBot e inténtalo de nuevo.",
  "error.mcp.redirectNoSignIn": "Este inicio de sesión ya no está activo. Vuelve a OpenBot e inicia sesión de nuevo.",
  "error.mcp.redirectNotWaiting":
    "OpenBot en este equipo no está esperando este inicio de sesión. Si lo iniciaste en la app web de OpenBot, en la app del teléfono o en otro equipo, copia la dirección completa de esta página desde la barra de direcciones y pégala allí, en la ventana de inicio de sesión. Si lo iniciaste en este equipo, vuelve a OpenBot e inicia sesión de nuevo.",
  "error.mcp.redirectSignedIn": "OpenBot ha iniciado sesión. Puedes cerrar esta ventana.",
  "error.mcp.redirectNotSaved": "El inicio de sesión no terminó. Vuelve a OpenBot para ver el motivo.",
  "error.mcp.signInFileUnreadable": "El archivo de inicio de sesión de MCP no se puede leer.",
  "error.mcp.signInFileTooLarge": "El archivo de inicio de sesión de MCP es demasiado grande.",
  "error.mcp.unsupported": "Este servidor no admite servidores MCP.",
  "error.mcp.signInOnHost": "Solo puedes iniciar sesión en un servidor MCP desde OpenBot en el equipo host.",
  "error.mcp.signInPageOnServer":
    "Esta página de inicio de sesión solo se abre en el servidor. Pide a un propietario o administrador del servidor que inicie sesión.",
  "error.mcp.signInPageOnServerSwitch":
    "Esta página de inicio de sesión solo se abre en el servidor. Cambia a este servidor y luego elige Iniciar sesión otra vez.",
  "error.mcp.signInAppUnsupported": "Este servidor no admite apps de inicio de sesión. Actualiza OpenBot en el host.",
  "error.mcp.redirectRelayed": "OpenBot envió el inicio de sesión al servidor. Puedes cerrar esta ventana.",
  "error.mcp.relayEnded": "Este inicio de sesión terminó. Vuelve a iniciarlo.",
  "error.mcp.signInLinkNotReady":
    "La página de inicio de sesión aún no está abierta. Inténtalo de nuevo en un momento.",
  "error.mcp.relayNoState":
    "La página de inicio de sesión del servidor no protege su dirección de retorno, así que OpenBot no la abre en este equipo.",
  "error.mcp.relayAddressInvalid":
    "Esta no es la dirección del final de este inicio de sesión. Copia la dirección completa del navegador.",
} as const satisfies PartialTranslation<typeof source>;
