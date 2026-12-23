import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/mobile/link";

export const messages = {
  "mobile.link.connectFailed": "OpenBot bağlantı kuramadı. Yeniden deneyin.",
  "mobile.link.invite.signInTitle": "Bu sunucuya katılmak için oturum açın",
  "mobile.link.invite.signInDescription":
    "Bilgisayarınızdaki OpenBot'ta QR kodu tarayın. Sonra daveti inceleyebilirsiniz.",
  "mobile.link.invite.cancel": "Davetten vazgeç",
  "mobile.link.pairing.title": "Bu telefonu bağla",
  "mobile.link.pairing.alreadySignedIn":
    "Oturumunuz zaten açık. Başka bir hesabı bağlamadan önce Ayarlar'dan çıkış yapın.",
  "mobile.link.pairing.description": "Bu Mobile Connect bağlantısını masaüstünüzden siz istediyseniz devam edin.",
  "mobile.link.pairing.accountService":
    "Bu bağlantı OpenBot hesap hizmetine değil, {origin} adresindeki hesap hizmetine bağlanır.",
  "mobile.link.pairing.connect": "Bağlantı kur",
  "mobile.link.plugin.title": "Eklentinin sayfasına git",
  "mobile.link.plugin.description": "Bu eklentiye OpenBot web sitesinden bakın.",
  "mobile.link.plugin.openFailed": "Eklentinin sayfası açılamadı.",
  "mobile.link.plugin.view": "Eklentiyi incele",
  "mobile.link.email.title": "Bu e-postayı bilgisayarda aç",
  "mobile.link.email.description": "E-posta sayfası bilgisayarındaki OpenBot’ta. E-postayı tarayıcıda da açabilirsin.",
  "mobile.link.email.browser": "Tarayıcıda aç",
  "mobile.link.email.openFailed": "E-posta tarayıcıda açılamadı.",
  "mobile.link.unavailable.title": "Bağlantıya ulaşılamıyor",
  "mobile.link.unavailable.description":
    "Bu bağlantı geçerli değil, artık erişilebilir değil ya da mobilde desteklenmiyor.",
  "mobile.link.unavailable.home": "Ana sayfaya git",
  "mobile.link.template.signInTitle": "Bu ajanı eklemek için oturum açın",
  "mobile.link.template.signInDescription":
    "Bilgisayarınızdaki OpenBot'ta QR kodu tarayın. Sonra ajanı eklemeden önce inceleyebilirsiniz.",
  "mobile.link.template.loading": "Ajan getiriliyor…",
  "mobile.link.template.creator": "Geliştiren: {name}",
  "mobile.link.template.section.instructions": "Talimat",
  "mobile.link.template.section.skills": "Becerileri",
  "mobile.link.template.section.noSkills": "Hiç beceri yok.",
  "mobile.link.template.section.routines": "Rutinleri",
  "mobile.link.template.section.noRoutines": "Hiç rutin yok.",
  "mobile.link.template.skill.local": "Yerel beceri (sadece SKILL.md)",
  "mobile.link.template.skill.marketplace": "Pazar yeri becerisi, sürüm {version}",
  "mobile.link.template.server.title": "Sunucuya yükle",
  "mobile.link.template.server.footer": "Yalnızca sahibi veya yöneticisi olduğunuz sunucular listelenir.",
  "mobile.link.template.server.updateRequired": "Paylaşılan ajan eklemek için bu sunucudaki OpenBot'u güncelleyin.",
  "mobile.link.template.server.none": "Paylaşılan ajan eklemek için bir sunucunun sahibi veya yöneticisi olmalısınız.",
  "mobile.link.template.install.action": "Ajanı ekle",
  "mobile.link.template.install.pending": "Ekleme sürüyor…",
  "mobile.link.template.install.failed": "Ajan eklenirken bir sorun çıktı.",
  "mobile.link.template.notFound.title": "Böyle bir ajan yok",
  "mobile.link.template.notFound.description": "Bu paylaşılan ajan yok veya geliştiricisi yayından kaldırdı.",
  "mobile.link.template.error.title": "Ajan getirilemedi",
  "mobile.link.template.error.loadFailed": "Paylaşılan ajan okunamadı. Yeniden deneyin.",
  "mobile.link.template.error.unsupported":
    "Bu sunucu paylaşılan ajan ekleyemiyor. Sunucuyu çalıştıran bilgisayardaki OpenBot'u güncelleyin.",
  "mobile.link.mcpInstall.signInTitle": "Bu MCP sunucusunu eklemek için giriş yap",
  "mobile.link.mcpInstall.signInDescription":
    "Bilgisayarındaki OpenBot'ta QR kodunu tara. Ardından MCP sunucusunu eklemeden önce inceleyebilirsin.",
  "mobile.link.mcpInstall.description": "Harici bir bağlantı, {url} adresindeki {name} MCP sunucusunu eklemek istiyor.",
  "mobile.link.mcpInstall.notSaved":
    "Bilgileri kontrol edip sonraki sayfada Ekle'ye dokunana kadar OpenBot hiçbir şey kaydetmez. Yalnızca bu bağlantıya güveniyorsan devam et.",
  "mobile.link.mcpInstall.server.title": "Sunucuya ekle",
  "mobile.link.mcpInstall.server.footer": "Yalnızca MCP sunucularını yönetebildiğin sunucular listelenir.",
  "mobile.link.mcpInstall.server.none":
    "Sunucularına MCP sunucusu ekleyemezsin. Bir sahibe veya yöneticiye sor ya da sunucudaki OpenBot'u güncelle.",
  "mobile.link.mcpInstall.refused.title": "Bu MCP sunucusu eklenemiyor",
  "mobile.link.mcpInstall.refused.config": "Bu bağlantı bozuk veya OpenBot'un okuyamadığı bir biçimde.",
  "mobile.link.mcpInstall.refused.name": "Bu bağlantıda geçerli bir sunucu adı yok.",
  "mobile.link.mcpInstall.refused.stdio":
    "Bu bağlantı bir komut çalıştırmak istiyor. Bağlantılar yalnızca uzak (HTTP) MCP sunucuları ekleyebilir. Komut eklemek için sunucuyu sunucu ayarlarından elle ekle.",
  "mobile.link.mcpInstall.refused.transport":
    "Bu bağlantı SSE aktarımını kullanıyor. Bağlantılar yalnızca Streamable HTTP kullanan MCP sunucuları ekleyebilir.",
  "mobile.link.mcpInstall.refused.credentials":
    "Bu bağlantı başlıklar veya ortam değerleri, örneğin anahtarlar içeriyor. OpenBot bunları bağlantıdan almaz. Sunucuyu elle ekle.",
  "mobile.link.mcpInstall.refused.url": "Bu bağlantıda geçerli bir http veya https sunucu adresi yok.",
} as const satisfies PartialTranslation<typeof source>;
