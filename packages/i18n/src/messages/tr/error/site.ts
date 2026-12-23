import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/site";

export const messages = {
  "error.site.absolutePath": "Sitenin dizini için mutlak bir yol seçin.",
  "error.site.rootSymlink": "Barındırılan sitelerde sembolik bağlantı kullanılamaz.",
  "error.site.notDirectory": "Site kaynağı bir dizin olmalı.",
  "error.site.outsideWorkspace": "Site, bu ajanın çalışma alanı veya OpenBot Shared içinde olmalı.",
  "error.site.packageJsonInvalid": "Sitenin package.json dosyası geçerli değil.",
  "error.site.astroServerOutput": "Astro statik çıktı kullanmalı.",
  "error.site.astroAdapter": "Astro sunucu bağdaştırıcıları ve React entegrasyonu kullanılamaz.",
  "error.site.astroApiRoutes": "Astro API rotaları ve sunucu eylemleri kullanılamaz.",
  "error.site.astroMiddleware": "Astro ara yazılımı ve sunucu kaynağı kullanılamaz.",
  "error.site.astroNotBuilt": "Önce Astro projesini derleyin. Mevcut dist/ dizini gerekli.",
  "error.site.astroDistNotDirectory": "Astro dist/ gerçek bir dizin olmalı.",
  "error.site.astroDistOutside": "Astro dist/ proje dizininin içinde kalmalı.",
  "error.site.directoryOutsideRoot": "Site dizinleri kaynak kökünün içinde kalmalı.",
  "error.site.siteTooLarge": "Sitenin boyutu 2 MB sınırını aşıyor.",
  "error.site.missingIndex": "Site kökü index.html içermeli.",
  "error.site.symlink": "Sembolik bağlantı kullanılamaz: {name}",
  "error.site.unsupportedEntry": "Site girdisi desteklenmiyor: {name}",
  "error.site.tooManyFiles": "Bir sitedeki dosya sayısı en çok {limit} olabilir.",
  "error.site.hiddenFile": "Gizli dosya kullanılamaz: {path}",
  "error.site.unsafePath": "Bu dosya yolu kabul edilmez: {path}",
  "error.site.secretFile": "Kimlik bilgilerine, özel anahtarlara ve sunucu kaynak koduna izin verilmez: {path}",
  "error.site.fileType": "Bu dosya türü kabul edilmez: {path}",
  "error.site.fileOutsideRoot": "Site dosyaları kaynak kökünün içinde kalmalı: {path}",
  "error.site.fileTooLarge": "Bir dosyanın boyutu 1 MB sınırının üzerinde: {path}",
  "error.site.uploadReleased":
    "OpenBot site için ayrılan yeri boşalttı. Bir sonraki yayında yeni bir yükleme başlayacak. {reason}",
  "error.site.uploadUnconfirmed":
    "Site listesini kontrol edin. Site yoksa OpenBot’u yeniden başlatmadan aynı yayınlama işlemine başladığınız yerde devam etmeyi deneyin. Tamamlanmamış bir yükleme en fazla {minutes} dk. boyunca bir yer tutabilir. Başka bir yayın bu yeri daha erken kullanabilir. {reason}",
  "error.site.hiddenUploadLimit":
    "Tamamlanmamış bir yükleme en fazla {minutes} dk. boyunca bir yer tutar ve site listesinde görünmez. Tamamlamak için aynı dosyaları yeniden yayınlayın. {reason}",
  "error.site.notListedHere":
    "Bu sunucu bu siteyi bulamıyor. Site başka bir sunucuya veya başka bir OpenBot hesabına ait olabilir, süresi dolmuş ya da silinmiş olabilir. Siteyi yayımlayan sunucudaki bir ajandan isteyin veya yeni bir adreste yeni bir site yayımlayın.",
  "error.site.serverLimit": {
    one: "Bu sunucu {count} etkin site sınırına ulaştı. Başka bir site yayımlamak için bir siteyi silin veya daha fazla site içeren bir plana sahip bulut sunucusu kullanın.",
    other:
      "Bu sunucu {count} etkin site sınırına ulaştı. Başka bir site yayımlamak için bir siteyi silin veya daha fazla site içeren bir plana sahip bulut sunucusu kullanın.",
  },
  "error.site.sharedLimit":
    "Hesabınızın planı olmayan sunucuları etkin sitelerini paylaşır ve hepsi kullanımda. Burada bir site yayımlamak için bu sunuculardan birindeki bir siteyi silin, lisansınıza kullanıcı ekleyin veya daha fazla site içeren bir plana sahip bir bulut sunucusu kullanın.",
  "error.site.accountLimit":
    "Hesabınız tüm sunucularında en fazla sayıda etkin siteye sahip: {count}. Başka bir site yayımlamak için bir siteyi silin.",
  "error.site.unlinkedLimit": {
    one: "Bu bilgisayar bir sunucu değil ve hesabı {count} etkin site sınırına ulaştı. Başka bir site yayımlamak için bir siteyi silin veya daha fazla site içeren bir plana sahip bulut sunucusu kullanın.",
    other:
      "Bu bilgisayar bir sunucu değil ve hesabı {count} etkin site sınırına ulaştı. Başka bir site yayımlamak için bir siteyi silin veya daha fazla site içeren bir plana sahip bulut sunucusu kullanın.",
  },
} as const satisfies PartialTranslation<typeof source>;
