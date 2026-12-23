import type { OnboardingFocus } from "./first-run-profile";

const typedWords = {
  shop: {
    words: [
      "shops?|stores?|orders|stock|inventory|products|product (?:descriptions?|pages?|texts?|photos?)",
      "e-?commerce|etsy|amazon|ebay|ordini",
    ],
    starts: [
      "shopif|woocommerce|prestashop|dropship|online-?shop|webshop|bestellung|lagerbest|tienda|pedido",
      "inventario|boutique|commandes|negozio|magazzino|webwinkel|bestelling|voorraad|sklep|zamówie|loja",
      "encomenda|estoque|магазин|заказ|mağaza|sipariş|stok|toko|pesanan",
    ],
    anywhere: [
      "ショップ|ストア|在庫|注文|쇼핑몰|스토어|재고|주문|店铺|网店|商店|订单|库存|店鋪|網店|訂單|庫存|ร้านค้า|สต็อก|คำสั่งซื้อ|متجر|مخزون|الطلبات",
      "חנות|הזמנות|מלאי",
    ],
  },
  sales: {
    words: ["sales|invoic(?:e|es|ing)|revenue|stripe|accounting|bookkeeping|taxes|expenses?|ventes"],
    starts: [
      "rechnung|umsatz|umsätz|buchhalt|factura|ventas|contabil|facture|comptab|fattur|vendite|factuur|omzet",
      "verkoop|boekhoud|faktur|sprzedaż|księgow|fatura|vendas|счета|счёт|продаж|бухгалт|выручк|satış",
      "muhasebe|penjualan|pembukuan",
    ],
    anywhere: [
      "売上|請求書|会計|매출|청구서|회계|销售|发票|账单|会计|銷售|發票|帳單|會計|ยอดขาย|ใบแจ้งหนี้|บัญชี|مبيعات|فاتورة|فواتير|محاسب",
      "מכירות|חשבוני",
    ],
  },
  social: {
    words: ["social|customers?|clients?|leads|marketing|ads?|advertising|followers|youtube"],
    starts: [
      "instagram|tiktok|facebook|linkedin|kunden|werbung|redes socia|cliente|publicid|réseaux sociaux",
      "publicit|klant|reclame|klient|reklam|соцсет|клиент|реклам|müşteri|sosyal medya|pelanggan|iklan",
      "media sosial",
    ],
    anywhere: [
      "集客|顧客|マーケティング|고객|마케팅|인스타|客户|营销|小红书|抖音|客戶|行銷|ลูกค้า|การตลาด|โซเชียล|عملاء|تسويق|לקוחות|שיווק",
    ],
  },
  daily: {
    words: [
      "meals?|recipes?|trips?|travel|holidays?|shopping|errands?|gifts?|plan my (?:day|week)|everyday",
      "recepten|spesa",
    ],
    starts: [
      "mahlzeit|rezept|reise|urlaub|einkauf|alltag|comida|receta|viaj|vacacion|compras|repas|recette|voyag",
      "vacance|ricett|viagg|vacanz|maaltijd|vakantie|boodschap|posiłk|przepis|podróż|wakacj|zakup|wyciecz",
      "refeiç|receita|viage|férias|рецепт|поездк|путешеств|отпуск|покупк|yemek|seyahat|tatil|alışveriş",
      "resep|perjalanan|liburan|belanja",
    ],
    anywhere: [
      "献立|レシピ|旅行|買い物|식단|레시피|여행|장보기|菜谱|食谱|食譜|旅游|旅遊|购物|購物|สูตรอาหาร|เที่ยว|ซื้อของ|وصفات|سفر|رحلة|تسوق|מתכונ",
      "טיול|חופשה|קניות",
    ],
  },
  email: {
    words: ["inbox|e-?mails?|mails?|repl(?:y|ies)|gmail"],
    starts: [
      "e-mail|email|mailbox|maile|posteingang|postfach|correo|courriel|poczt|skrzynk|почт|имейл|e-?posta",
      "surel",
    ],
    anywhere: ["メール|메일|邮件|邮箱|郵件|信箱|อีเมล|بريد|מייל|דוא"],
  },
  coding: {
    words: ["cod(?:e|ing)|software|programming|bugs?|developers?|development|kode|kodu?"],
    starts: [
      "programmier|código|logiciel|programmation|programmazione|programação|programowan|программир|yazılım",
      "pemrograman",
    ],
    anywhere: ["コード|プログラミング|코딩|编程|代码|代碼|程式|เขียนโค้ด|برمجة|תכנות"],
  },
  research: {
    words: ["search|sources|study"],
    starts: [
      "research|compar(?!t)|recherch|vergleich|investig|busca|ricerc|confront|onderzoek|vergelijk|porówn",
      "wyszuk|pesquis|сравн|исследов|найти|araştır|karşılaştır|riset|banding",
    ],
    anywhere: [
      "調べ|比較|調査|検索|비교|조사|검색|比较|研究|搜索|搜尋|查找|เปรียบเทียบ|ค้นหา|ค้นคว้า|بحث|قارن|مقارنة|השווא|חיפוש|מחקר",
    ],
  },
  writing: {
    words: ["edit(?:ing)?|drafts?|documents?|posts?|notes|letters?|briefe?|cartas?|lettera|lettere"],
    starts: [
      "writ(?:e|ing)|schreib|escrib|redact|écri(?:re|v)|rédig|lettre|scriv|schrijf|schrijv|pisa(?:ć|ni)",
      "napis|escrev|напис|писать|yazı|mektup|menulis|surat",
    ],
    anywhere: ["書|文章|手紙|편지|글쓰기|작성|写|寫|เขียน|จดหมาย|اكتب|كتابة|رسالة|לכתוב|כתיבה|מכתב"],
  },
} as const satisfies Record<OnboardingFocus, Record<"words" | "starts" | "anywhere", readonly string[]>>;

const typedFocus = (["shop", "sales", "daily", "email", "social", "coding", "research", "writing"] as const).map(
  (focus) => {
    const { words, starts, anywhere } = typedWords[focus];
    const wordStart = `(?<!\\p{L})(?:(?:${words.join("|")})(?!\\p{L})|${starts.join("|")})`;
    return { focus, matches: new RegExp(`${wordStart}|${anywhere.join("|")}`, "iu") };
  },
);

export function typedGoalFocus(task: string): OnboardingFocus | undefined {
  const text = task.normalize("NFC");
  return typedFocus.find(({ matches }) => matches.test(text))?.focus;
}
