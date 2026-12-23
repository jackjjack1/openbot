import { useSegments } from "expo-router";

const MAILBOXES_PAGES = {
  template: "/email-mailboxes/template",
  signature: "/email-mailboxes/signature",
} as const;

const COMPOSE_PAGES = {
  template: "/email-compose/template",
  signature: "/email-compose/signature",
} as const;

export function useEmailSheetPages() {
  const segments = useSegments();
  return segments.some((segment: string) => segment === "email-compose") ? COMPOSE_PAGES : MAILBOXES_PAGES;
}
