import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.publicAddressUnavailable": "공개 HTTPS 주소가 준비되지 않았습니다. 1분 후에 다시 시도하세요.",
  "error.mcp.linkOwner": "서버를 연결할 수 없습니다. 두 서버가 같은 소유자 계정에 게시되었는지 확인하세요.",
  "error.mcp.linkCheckFailed": "OpenBot에서 서버 계정을 확인할 수 없습니다. 나중에 다시 시도하세요.",
  "error.mcp.linkCallNotSent":
    "이 서버가 연결된 서버에 접속할 수 없어 호출이 실행되지 않았습니다. 다시 시도해도 안전합니다. 문제가 계속되면 상대 서버가 온라인이고 ‘Server links’에서 여전히 연결되어 있는지 확인하세요.",
  "error.mcp.linkCallUnconfirmed":
    "연결된 서버의 응답이 도착하지 않았습니다. 작업이 완료되었을 수 있습니다. 먼저 결과를 확인하세요. 실행되지 않았다면 같은 requestId로 호출을 반복하세요.",
  "error.mcp.linkCallUnlinked":
    "상대 서버가 더 이상 이 서버와 연결되어 있지 않아 호출이 실행되지 않았습니다. ‘Server links’에서 연결을 다시 켤 수 있습니다.",
  "error.mcp.linkDataTooLarge":
    "요청 또는 응답이 서버 연결에서 처리하기에 너무 큽니다. 한 번의 호출에서 보내거나 읽는 데이터를 줄이세요. 변경하는 호출이라면 먼저 결과를 확인하세요.",
  "error.mcp.redirectByName": "이 주소는 이름으로 접근할 수 없어요.",
  "error.mcp.redirectNotSignIn": "이 주소는 로그인 과정에 속하지 않아요.",
  "error.mcp.redirectRefused": "로그인이 거부되었어요. OpenBot으로 돌아가 다시 시도해 주세요.",
  "error.mcp.redirectNoSignIn": "이 로그인은 더 이상 유효하지 않아요. OpenBot으로 돌아가서 로그인을 다시 시작하세요.",
  "error.mcp.redirectNotWaiting":
    "이 컴퓨터의 OpenBot은 이 로그인을 기다리고 있지 않아요. OpenBot 웹 앱, 휴대폰 앱 또는 다른 컴퓨터에서 시작했다면 주소 표시줄에서 이 페이지의 전체 주소를 복사해 그곳의 로그인 창에 붙여 넣으세요. 이 컴퓨터에서 시작했다면 OpenBot으로 돌아가서 로그인을 다시 시작하세요.",
  "error.mcp.redirectSignedIn": "OpenBot에 로그인했어요. 이 창을 닫아도 돼요.",
  "error.mcp.redirectNotSaved": "로그인이 완료되지 않았어요. OpenBot으로 돌아가 이유를 확인하세요.",
  "error.mcp.signInFileUnreadable": "MCP 로그인 파일을 읽을 수 없어요.",
  "error.mcp.signInFileTooLarge": "MCP 로그인 파일이 너무 커요.",
  "error.mcp.unsupported": "이 서버는 MCP 서버를 지원하지 않아요.",
  "error.mcp.signInOnHost": "MCP 서버 로그인은 호스트 컴퓨터의 OpenBot에서만 할 수 있어요.",
  "error.mcp.signInPageOnServer":
    "이 로그인 페이지는 서버에서만 열립니다. 서버의 소유자나 관리자에게 로그인을 요청하세요.",
  "error.mcp.signInPageOnServerSwitch":
    "이 로그인 페이지는 서버에서만 열립니다. 이 서버로 전환한 다음 '로그인'을 다시 선택하세요.",
  "error.mcp.signInAppUnsupported": "이 서버는 로그인 앱을 지원하지 않아요. 호스트에서 OpenBot을 업데이트해 주세요.",
  "error.mcp.redirectRelayed": "OpenBot이 로그인 정보를 서버로 보냈어요. 이 창을 닫아도 돼요.",
  "error.mcp.relayEnded": "이 로그인이 종료되었어요. 다시 시작해 주세요.",
  "error.mcp.signInLinkNotReady": "로그인 페이지가 아직 열리지 않았습니다. 잠시 후 다시 시도하세요.",
  "error.mcp.relayNoState": "서버의 로그인 페이지가 돌아올 주소를 보호하지 않아서 OpenBot이 이 컴퓨터에서 열지 않아요.",
  "error.mcp.relayAddressInvalid": "이 로그인의 마지막 주소가 아니에요. 브라우저에서 전체 주소를 복사해 주세요.",
} as const satisfies PartialTranslation<typeof source>;
