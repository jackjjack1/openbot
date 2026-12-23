import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.publicAddressUnavailable": "Publiczny adres HTTPS nie jest gotowy. Spróbuj ponownie za minutę.",
  "error.mcp.linkOwner":
    "Nie można połączyć tych serwerów. Sprawdź, czy oba opublikowano na tym samym koncie właściciela.",
  "error.mcp.linkCheckFailed": "OpenBot nie mógł sprawdzić kont serwerów. Spróbuj ponownie później.",
  "error.mcp.linkCallNotSent":
    "Wywołanie nie zostało wykonane, ponieważ ten serwer nie mógł połączyć się z powiązanym serwerem. Można bezpiecznie spróbować ponownie. Jeśli problem się powtarza, sprawdź, czy drugi serwer jest online i nadal jest powiązany w „Server links”.",
  "error.mcp.linkCallUnconfirmed":
    "Odpowiedź powiązanego serwera nie dotarła. Działanie mogło zostać ukończone. Najpierw sprawdź jego wynik. Jeśli nie zostało wykonane, powtórz wywołanie z tym samym requestId.",
  "error.mcp.linkCallUnlinked":
    "Wywołanie nie zostało wykonane, ponieważ drugi serwer nie jest już powiązany z tym serwerem. Można ponownie włączyć powiązanie w „Server links”.",
  "error.mcp.linkDataTooLarge":
    "Żądanie lub jego odpowiedź są za duże dla powiązania serwerów. Wysyłaj lub odczytuj mniej danych w jednym wywołaniu. Jeśli wywołanie wprowadza zmianę, najpierw sprawdź jego wynik.",
  "error.mcp.redirectByName": "Ten adres nie jest osiągalny po nazwie.",
  "error.mcp.redirectNotSignIn": "Ten adres nie jest częścią logowania.",
  "error.mcp.redirectRefused": "Logowanie zostało odrzucone. Wróć do OpenBot i spróbuj ponownie.",
  "error.mcp.redirectNoSignIn": "To logowanie nie jest już aktywne. Wróć do OpenBot i rozpocznij logowanie ponownie.",
  "error.mcp.redirectNotWaiting":
    "OpenBot na tym komputerze nie czeka na to logowanie. Jeśli rozpoczęto je w aplikacji webowej OpenBot, w aplikacji na telefon lub na innym komputerze, skopiuj pełny adres tej strony z paska adresu i wklej go tam w oknie logowania. Jeśli rozpoczęto je na tym komputerze, wróć do OpenBot i rozpocznij logowanie ponownie.",
  "error.mcp.redirectSignedIn": "OpenBot jest zalogowany. Możesz zamknąć to okno.",
  "error.mcp.redirectNotSaved": "Logowanie nie zostało zakończone. Wróć do OpenBot, aby zobaczyć powód.",
  "error.mcp.signInFileUnreadable": "Nie można odczytać pliku logowania MCP.",
  "error.mcp.signInFileTooLarge": "Plik logowania MCP jest za duży.",
  "error.mcp.unsupported": "Ten serwer nie obsługuje serwerów MCP.",
  "error.mcp.signInOnHost": "Logowanie do serwera MCP działa tylko w OpenBot na komputerze hosta.",
  "error.mcp.signInPageOnServer":
    "Ta strona logowania otwiera się tylko na serwerze. Poproś właściciela lub administratora serwera o zalogowanie się.",
  "error.mcp.signInPageOnServerSwitch":
    "Ta strona logowania otwiera się tylko na serwerze. Przełącz się na ten serwer, a potem ponownie wybierz Zaloguj się.",
  "error.mcp.signInAppUnsupported": "Ten serwer nie obsługuje aplikacji logowania. Zaktualizuj OpenBot na hoście.",
  "error.mcp.redirectRelayed": "OpenBot wysłał logowanie do serwera. Możesz zamknąć to okno.",
  "error.mcp.relayEnded": "To logowanie się zakończyło. Rozpocznij je ponownie.",
  "error.mcp.signInLinkNotReady": "Strona logowania nie jest jeszcze otwarta. Spróbuj ponownie za chwilę.",
  "error.mcp.relayNoState":
    "Strona logowania serwera nie chroni swojego adresu powrotu, więc OpenBot nie otworzy jej na tym komputerze.",
  "error.mcp.relayAddressInvalid": "To nie jest adres z końca tego logowania. Skopiuj pełny adres z przeglądarki.",
} as const satisfies PartialTranslation<typeof source>;
