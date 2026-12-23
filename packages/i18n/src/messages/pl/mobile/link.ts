import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/link";

export const messages = {
  "mobile.link.connectFailed": "OpenBot nie mógł się połączyć. Spróbuj ponownie.",
  "mobile.link.invite.signInTitle": "Zaloguj się, aby dołączyć do tego serwera",
  "mobile.link.invite.signInDescription":
    "Zeskanuj kod QR w OpenBot na komputerze. Potem możesz przejrzeć zaproszenie.",
  "mobile.link.invite.cancel": "Anuluj zaproszenie",
  "mobile.link.pairing.title": "Połącz ten telefon",
  "mobile.link.pairing.alreadySignedIn":
    "Logowanie jest już aktywne. Wyloguj się w Ustawieniach, zanim połączysz inne konto.",
  "mobile.link.pairing.description": "Kontynuuj tylko wtedy, gdy ten link Mobile Connect pochodzi z twojego komputera.",
  "mobile.link.pairing.accountService":
    "Ten link łączy z usługą kont pod adresem {origin}, a nie z usługą kont OpenBot.",
  "mobile.link.pairing.connect": "Połącz",
  "mobile.link.plugin.title": "Otwórz stronę wtyczki",
  "mobile.link.plugin.description": "Zobacz tę wtyczkę na stronie OpenBot.",
  "mobile.link.plugin.openFailed": "Nie udało się otworzyć strony wtyczki.",
  "mobile.link.plugin.view": "Zobacz wtyczkę",
  "mobile.link.email.title": "Otwórz ten e-mail na komputerze",
  "mobile.link.email.description":
    "Strona poczty jest w OpenBot na komputerze. Możesz też otworzyć e-mail w przeglądarce.",
  "mobile.link.email.browser": "Otwórz w przeglądarce",
  "mobile.link.email.openFailed": "Nie udało się otworzyć e-maila w przeglądarce.",
  "mobile.link.unavailable.title": "Link niedostępny",
  "mobile.link.unavailable.description":
    "Ten link jest nieprawidłowy, nie jest już dostępny albo nie działa na telefonie.",
  "mobile.link.unavailable.home": "Przejdź do ekranu głównego",
  "mobile.link.template.signInTitle": "Zaloguj się, aby dodać tego agenta",
  "mobile.link.template.signInDescription":
    "Zeskanuj kod QR w OpenBot na komputerze. Potem możesz przejrzeć agenta, zanim go dodasz.",
  "mobile.link.template.loading": "Wczytywanie agenta…",
  "mobile.link.template.creator": "Autor: {name}",
  "mobile.link.template.section.instructions": "Instrukcje",
  "mobile.link.template.section.skills": "Umiejętności",
  "mobile.link.template.section.noSkills": "Brak umiejętności.",
  "mobile.link.template.section.routines": "Rutyny",
  "mobile.link.template.section.noRoutines": "Brak rutyn.",
  "mobile.link.template.skill.local": "Lokalna umiejętność (tylko SKILL.md)",
  "mobile.link.template.skill.marketplace": "Umiejętność z Marketplace, wersja {version}",
  "mobile.link.template.server.title": "Dodaj do serwera",
  "mobile.link.template.server.footer":
    "Lista zawiera tylko serwery, na których jesteś właścicielem lub administratorem.",
  "mobile.link.template.server.updateRequired":
    "Zaktualizuj OpenBot na tym serwerze, aby dodawać udostępnionych agentów.",
  "mobile.link.template.server.none":
    "Aby dodać udostępnionego agenta, musisz być właścicielem lub administratorem serwera.",
  "mobile.link.template.install.action": "Dodaj agenta",
  "mobile.link.template.install.pending": "Dodawanie…",
  "mobile.link.template.install.failed": "Nie udało się dodać agenta.",
  "mobile.link.template.notFound.title": "Nie znaleziono agenta",
  "mobile.link.template.notFound.description":
    "Ten udostępniony agent nie istnieje albo jego autor wycofał publikację.",
  "mobile.link.template.error.title": "Nie udało się wczytać agenta",
  "mobile.link.template.error.loadFailed": "Nie udało się odczytać udostępnionego agenta. Spróbuj ponownie.",
  "mobile.link.template.error.unsupported":
    "Ten serwer nie może dodawać udostępnionych agentów. Zaktualizuj OpenBot na komputerze, na którym działa serwer.",
  "mobile.link.mcpInstall.signInTitle": "Zaloguj się, aby dodać ten serwer MCP",
  "mobile.link.mcpInstall.signInDescription":
    "Zeskanuj kod QR w OpenBot na komputerze. Potem możesz sprawdzić serwer MCP przed dodaniem.",
  "mobile.link.mcpInstall.description": "Zewnętrzny link prosi o dodanie serwera MCP {name} pod adresem {url}.",
  "mobile.link.mcpInstall.notSaved":
    "OpenBot nic nie zapisze, dopóki nie sprawdzisz danych i nie stukniesz Dodaj na następnej stronie. Kontynuuj tylko, jeśli ufasz temu linkowi.",
  "mobile.link.mcpInstall.server.title": "Dodaj do serwera",
  "mobile.link.mcpInstall.server.footer": "Na liście są tylko serwery, na których możesz zarządzać serwerami MCP.",
  "mobile.link.mcpInstall.server.none":
    "Nie możesz dodawać serwerów MCP na swoich serwerach. Poproś właściciela lub administratora albo zaktualizuj OpenBot na serwerze.",
  "mobile.link.mcpInstall.refused.title": "Nie można dodać tego serwera MCP",
  "mobile.link.mcpInstall.refused.config":
    "Ten link jest uszkodzony albo ma format, którego OpenBot nie umie odczytać.",
  "mobile.link.mcpInstall.refused.name": "Ten link nie ma prawidłowej nazwy serwera.",
  "mobile.link.mcpInstall.refused.stdio":
    "Ten link prosi o uruchomienie polecenia. Linki mogą dodawać tylko zdalne serwery MCP (HTTP). Aby dodać polecenie, dodaj serwer ręcznie w ustawieniach serwera.",
  "mobile.link.mcpInstall.refused.transport":
    "Ten link używa transportu SSE. Linki mogą dodawać tylko serwery MCP, które używają Streamable HTTP.",
  "mobile.link.mcpInstall.refused.credentials":
    "Ten link zawiera nagłówki lub wartości środowiska, na przykład klucze. OpenBot nie pobiera ich z linku. Dodaj serwer ręcznie.",
  "mobile.link.mcpInstall.refused.url": "Ten link nie ma prawidłowego adresu serwera http lub https.",
} as const satisfies PartialTranslation<typeof source>;
