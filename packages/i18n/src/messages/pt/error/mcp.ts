import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.publicAddressUnavailable": "O endereço HTTPS público não está pronto. Tente novamente em um minuto.",
  "error.mcp.linkOwner":
    "Não foi possível vincular estes servidores. Verifique se ambos estão publicados na mesma conta de proprietário.",
  "error.mcp.linkCheckFailed":
    "O OpenBot não conseguiu verificar as contas dos servidores. Tente novamente mais tarde.",
  "error.mcp.linkCallNotSent":
    "A chamada não foi executada porque este servidor não conseguiu se conectar ao servidor vinculado. É seguro tentar novamente. Se isso continuar, verifique se o outro servidor está on-line e ainda vinculado em “Server links”.",
  "error.mcp.linkCallUnconfirmed":
    "A resposta do servidor vinculado não chegou. A ação pode ter sido concluída. Verifique primeiro o resultado. Se ela não foi executada, repita a chamada com o mesmo requestId.",
  "error.mcp.linkCallUnlinked":
    "A chamada não foi executada porque o outro servidor não está mais vinculado a este servidor. Uma pessoa pode ativar o vínculo novamente em “Server links”.",
  "error.mcp.linkDataTooLarge":
    "A solicitação ou a resposta é grande demais para um vínculo entre servidores. Envie ou leia menos dados em cada chamada. Se a chamada fizer uma alteração, verifique primeiro o resultado.",
  "error.mcp.redirectByName": "Não é possível acessar este endereço pelo nome.",
  "error.mcp.redirectNotSignIn": "Este endereço não faz parte de um login.",
  "error.mcp.redirectRefused": "O login foi recusado. Volte ao OpenBot e tente novamente.",
  "error.mcp.redirectNoSignIn": "Este login não está mais ativo. Volte ao OpenBot e inicie o login novamente.",
  "error.mcp.redirectNotWaiting":
    "O OpenBot neste computador não está aguardando este login. Se você o iniciou no app web do OpenBot, no app do celular ou em outro computador, copie o endereço completo desta página na barra de endereços e cole-o na janela de login de lá. Se você o iniciou neste computador, volte ao OpenBot e inicie o login novamente.",
  "error.mcp.redirectSignedIn": "Login do OpenBot concluído. Você pode fechar esta janela.",
  "error.mcp.redirectNotSaved": "O login não foi concluído. Volte ao OpenBot para ver o motivo.",
  "error.mcp.signInFileUnreadable": "O arquivo de login MCP não pode ser lido.",
  "error.mcp.signInFileTooLarge": "O arquivo de login MCP é muito grande.",
  "error.mcp.unsupported": "Os servidores MCP não são compatíveis com este servidor.",
  "error.mcp.signInOnHost": "O login em um servidor MCP só funciona no OpenBot do computador anfitrião.",
  "error.mcp.signInPageOnServer":
    "Esta página de login abre apenas no servidor. Peça a um proprietário ou administrador do servidor para fazer login.",
  "error.mcp.signInPageOnServerSwitch":
    "Esta página de login abre apenas no servidor. Mude para este servidor e depois escolha Entrar de novo.",
  "error.mcp.signInAppUnsupported":
    "Este servidor não é compatível com apps de login. Atualize o OpenBot no computador anfitrião.",
  "error.mcp.redirectRelayed": "O OpenBot enviou o login para o servidor. Você pode fechar esta janela.",
  "error.mcp.relayEnded": "Este login terminou. Inicie-o novamente.",
  "error.mcp.signInLinkNotReady": "A página de login ainda não está aberta. Tente novamente em instantes.",
  "error.mcp.relayNoState":
    "A página de login do servidor não protege o endereço de retorno, então o OpenBot não a abre neste computador.",
  "error.mcp.relayAddressInvalid": "Este não é o endereço do fim deste login. Copie o endereço completo do navegador.",
} as const satisfies PartialTranslation<typeof source>;
