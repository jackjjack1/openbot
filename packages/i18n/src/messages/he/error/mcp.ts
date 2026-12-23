import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/mcp";

export const messages = {
  "error.mcp.publicAddressUnavailable": "כתובת ה-HTTPS הציבורית אינה מוכנה. נסה שוב בעוד דקה.",
  "error.mcp.linkOwner": "לא ניתן לקשר את השרתים. יש לבדוק ששניהם פורסמו באותו חשבון בעלים.",
  "error.mcp.linkCheckFailed": "לא ניתן היה לאמת את חשבונות השרתים ב־OpenBot. יש לנסות שוב מאוחר יותר.",
  "error.mcp.linkCallNotSent":
    "הקריאה לא בוצעה, כי השרת הזה לא הצליח להתחבר לשרת המקושר. אפשר לנסות שוב בבטחה. אם זה נמשך, יש לוודא שהשרת השני מחובר לרשת ועדיין מקושר תחת ”Server links“.",
  "error.mcp.linkCallUnconfirmed":
    "התשובה של השרת המקושר לא הגיעה. ייתכן שהפעולה הושלמה. יש לבדוק קודם את התוצאה. אם הפעולה לא בוצעה, יש לחזור על הקריאה עם אותו requestId.",
  "error.mcp.linkCallUnlinked":
    "הקריאה לא בוצעה, כי השרת השני כבר לא מקושר לשרת הזה. אפשר להפעיל שוב את הקישור תחת ”Server links“.",
  "error.mcp.linkDataTooLarge":
    "הבקשה או התשובה שלה גדולות מדי לקישור בין שרתים. יש לשלוח או לקרוא פחות נתונים בכל קריאה. אם הקריאה מבצעת שינוי, יש לבדוק קודם את התוצאה.",
  "error.mcp.redirectByName": "הכתובת הזו אינה נגישה לפי שם.",
  "error.mcp.redirectNotSignIn": "הכתובת הזו אינה חלק מהתחברות.",
  "error.mcp.redirectRefused": "ההתחברות נדחתה. יש לחזור אל OpenBot ולנסות שוב.",
  "error.mcp.redirectNoSignIn": "ההתחברות הזו כבר לא פעילה. אפשר לחזור ל-OpenBot ולהתחיל את ההתחברות מחדש.",
  "error.mcp.redirectNotWaiting":
    "OpenBot במחשב הזה לא מחכה להתחברות הזו. אם התחלתם אותה באפליקציית הרשת של OpenBot, באפליקציה בטלפון או במחשב אחר, העתיקו את הכתובת המלאה של הדף הזה משורת הכתובת והדביקו אותה בחלון ההתחברות שם. אם התחלתם אותה במחשב הזה, חזרו ל-OpenBot והתחילו את ההתחברות מחדש.",
  "error.mcp.redirectSignedIn": "OpenBot מחובר. אפשר לסגור את החלון הזה.",
  "error.mcp.redirectNotSaved": "ההתחברות לא הסתיימה. חזרו ל-OpenBot כדי לראות למה.",
  "error.mcp.signInFileUnreadable": "לא ניתן לקרוא את קובץ ההתחברות של MCP.",
  "error.mcp.signInFileTooLarge": "קובץ ההתחברות של MCP גדול מדי.",
  "error.mcp.unsupported": "שרתי MCP אינם נתמכים בשרת הזה.",
  "error.mcp.signInOnHost": "התחברות לשרת MCP פועלת רק ב-OpenBot במחשב המארח.",
  "error.mcp.signInPageOnServer": "דף ההתחברות הזה נפתח רק בשרת. יש לבקש מבעלים או ממנהל של השרת להתחבר.",
  "error.mcp.signInPageOnServerSwitch": "דף ההתחברות הזה נפתח רק בשרת. יש לעבור לשרת הזה, ואז לבחור שוב התחברות.",
  "error.mcp.signInAppUnsupported": "השרת הזה אינו תומך באפליקציות התחברות. יש לעדכן את OpenBot במארח.",
  "error.mcp.redirectRelayed": "OpenBot שלח את ההתחברות לשרת. אפשר לסגור את החלון הזה.",
  "error.mcp.relayEnded": "ההתחברות הזו הסתיימה. יש להתחיל אותה מחדש.",
  "error.mcp.signInLinkNotReady": "דף ההתחברות עוד לא נפתח. אפשר לנסות שוב בעוד רגע.",
  "error.mcp.relayNoState": "דף ההתחברות של השרת אינו מגן על כתובת החזרה שלו, ולכן OpenBot אינו פותח אותו במחשב הזה.",
  "error.mcp.relayAddressInvalid": "זו אינה הכתובת שבסוף ההתחברות הזו. יש להעתיק את הכתובת המלאה מהדפדפן.",
} as const satisfies PartialTranslation<typeof source>;
