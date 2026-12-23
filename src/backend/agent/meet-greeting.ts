export const nameMarks = ",.:;!?—…，、。：；！？｡､،؛؟";
export const leadingMarks = new RegExp(`^[\\s${nameMarks}-]+`, "u");

const spacedGreetings = [
  "hey|hi|hello|okay|ok|good (?:morning|afternoon|evening)",
  "hallo|guten (?:morgen|tag|abend)",
  "hola|buenos días|buenas (?:tardes|noches)",
  "salut|bonjour|bonsoir|coucou|hé",
  "ciao|ehi|salve|buongiorno|buonasera",
  "hoi|goede(?:morgen|middag|navond)",
  "hej|cześć|witaj|dzień dobry|dobry wieczór",
  "olá|oi|bom dia|boa (?:tarde|noite)",
  "halo|hai|selamat (?:pagi|siang|sore|malam)",
  "merhaba|selam|günaydın|[iİ]yi (?:günler|akşamlar)",
  "привет|здравствуй(?:те)?|добрый (?:день|вечер)|доброе утро",
  "مرحبا|مرحبًا|مرحباً|أهلا|أهلًا|أهلاً|السلام عليكم|صباح الخير|مساء الخير",
  "שלום|היי|הי|בוקר טוב|ערב טוב",
  "안녕|안녕하세요",
].join("|");
const unspacedGreetings = [
  "こんにちは|こんばんは|おはよう(?:ございます)?",
  "你好|您好|嗨|嘿|早安|午安|早上好|下午好|晚上好|哈喽|哈囉",
  "สวัสดี(?:ครับ|ค่ะ|คะ)?",
].join("|");
const separator = `[\\s¡¿${nameMarks}]`;
const greeting = new RegExp(`^(?:(?:${spacedGreetings})${separator}+|(?:${unspacedGreetings})${separator}*)`, "iu");

export function withoutGreeting(spoken: string) {
  const greeted = greeting.exec(spoken);
  return greeted ? spoken.slice(greeted[0].length) : undefined;
}
