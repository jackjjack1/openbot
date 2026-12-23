import type { PartialTranslation } from "../../message";
import type { messages as source } from "../en/marketplace";

export const messages = {
  "marketplace.category.coding": "Pemrograman",
  "marketplace.category.design": "Desain",
  "marketplace.category.dataAnalytics": "Data & Analitik",
  "marketplace.category.documents": "Dokumen",
  "marketplace.category.productivity": "Produktivitas",
  "marketplace.category.research": "Riset",
  "marketplace.category.automation": "Otomatisasi",
  "marketplace.category.other": "Lainnya",
  "marketplace.loadFailed": "Gagal memuat Marketplace.",
  "marketplace.loading.skills": "Memuat keahlian",
  "marketplace.loading.agents": "Memuat agen",
  "marketplace.noMatch.skills": "Tidak ada keahlian yang cocok dengan pencarian ini.",
  "marketplace.noMatch.agents": "Tidak ada agen yang cocok dengan pencarian ini.",
  "marketplace.loadMore": "Muat lagi",
  "marketplace.version": "Versi {version}",
  "marketplace.title": "Marketplace",
  "marketplace.kinds": "Jenis konten Marketplace",
  "marketplace.tab.agents": "Agen",
  "marketplace.tab.skills": "Keahlian",
  "marketplace.description.apps": "Hubungkan alat dan layanan yang digunakan agen Anda.",
  "marketplace.description.agents": "Agen siap pakai dengan instruksi dan keahlian sendiri.",
  "marketplace.description.skills": "Instruksi yang mengajarkan agen cara mengerjakan tugas atau menggunakan alat.",
  "marketplace.plugins.missing": "Plugin ini tidak ada di katalog OpenBot.",
  "marketplace.agents.loadingDetail": "Memuat detail agen…",
  "marketplace.agents.skills": "Keahlian",
  "marketplace.agents.routines": "Rutinitas",
  "marketplace.agents.routineInactive": "Tidak aktif",
  "marketplace.agents.by": "oleh {name}",
  "marketplace.agents.routineCount": { other: "{count} rutinitas" },
  "marketplace.agents.yours": "Agen Anda",
  "marketplace.agents.all": "Semua agen",
  "marketplace.agents.missing": "Agen ini tidak ada di Marketplace.",
  "marketplace.agents.trust.reviewed":
    "Dibuat oleh pengguna OpenBot lain. OpenBot telah meninjaunya sebelum diterbitkan.",
  "marketplace.agents.trust.reviewedBeforeAdd":
    "Dibuat oleh pengguna OpenBot lain. OpenBot telah meninjaunya sebelum diterbitkan. Setelah ditambahkan, agen ini dapat bertindak atas nama Anda.",
  "marketplace.agents.trust.pending": "Dibagikan oleh pembuatnya sebelum ditinjau OpenBot.",
  "marketplace.agents.trust.pendingBeforeAdd":
    "Dibagikan oleh pembuatnya sebelum ditinjau OpenBot. Setelah ditambahkan, agen ini dapat bertindak atas nama Anda.",
  "marketplace.agents.source.pending": "Belum ditinjau",
  "marketplace.skill.loading": "Memuat keahlian",
  "marketplace.try.readFailed": "OpenBot tidak dapat membaca keahlian agen ini. Coba lagi.",
  "marketplace.try.enable": "Aktifkan keahlian ini di pengaturan agen untuk mencobanya.",
  "marketplace.try.repair": "Perbaiki keahlian ini di pengaturan agen untuk mencobanya.",
  "marketplace.try.update": "Perbarui keahlian ini untuk mencoba versi ini.",
  "marketplace.try.composerUnavailable": "Kotak pesan agen tidak tersedia.",
  "marketplace.open": "Buka {name}",
  "marketplace.tab.apps": "Aplikasi",
  "marketplace.crumbs.label": "Lokasi",
  "marketplace.search.label": "Cari di Marketplace",
  "marketplace.search.placeholder": "Cari",
  "marketplace.installs": { other: "{installs} instalasi" },
  "marketplace.filter.clear": "Hapus filter",
  "marketplace.noMatch.apps": "Tidak ada aplikasi yang cocok dengan pencarian ini.",
  "marketplace.noMatch.filters": "Tidak ada yang sesuai dengan filter.",
  "marketplace.noMatch.showAgents": { other: "Tampilkan {count} agen" },
  "marketplace.noMatch.showApps": { other: "Tampilkan {count} aplikasi" },
  "marketplace.noMatch.showSkills": { other: "Tampilkan {count} keahlian" },
  "marketplace.empty.agents": "Belum ada agen di Marketplace.",
  "marketplace.empty.apps": "Belum ada aplikasi di Marketplace.",
  "marketplace.empty.skills": "Belum ada keahlian di Marketplace.",
  "marketplace.properties.creator": "Pembuat",
  "marketplace.properties.category": "Kategori",
  "marketplace.properties.version": "Versi",
  "marketplace.properties.updated": "Diperbarui",
  "marketplace.properties.installs": "Instalasi",
  "marketplace.agent.add": "Tambah",
  "marketplace.agent.addNamed": "Tambah {name}",
  "marketplace.agent.addAgent": "Tambah agen",
  "marketplace.agent.added": "Ditambahkan",
  "marketplace.agent.updateAvailable": "Pembaruan tersedia",
  "marketplace.agent.update": "Perbarui",
  "marketplace.agent.openChat": "Buka obrolan",
  "marketplace.agentUpdate.title": "Perbarui {name}?",
  "marketplace.agentUpdate.body": {
    other: "{count} keahlian memiliki perubahan lokal. Perubahan tetap tersimpan kecuali Anda memilih Ganti.",
  },
  "marketplace.agentUpdate.listLabel": "Keahlian dengan perubahan lokal",
  "marketplace.agentUpdate.keep": "Perubahan Anda dipertahankan",
  "marketplace.agentUpdate.lost": "Perubahan Anda akan hilang",
  "marketplace.agentUpdate.choiceLabel": "Pertahankan atau ganti {name}",
  "marketplace.agentUpdate.keepOption": "Pertahankan",
  "marketplace.agentUpdate.replace": "Ganti",
  "marketplace.agentUpdate.others": { other: "{count} keahlian lain juga diperbarui." },
  "marketplace.agentUpdate.confirm": "Perbarui agen",
  "marketplace.app.connect": "Hubungkan",
  "marketplace.app.reconnect": "Hubungkan kembali",
  "marketplace.app.connectNamed": "Hubungkan {name}",
  "marketplace.app.reconnectNamed": "Hubungkan kembali {name}",
  "marketplace.app.connected": "Terhubung",
  "marketplace.app.attention": "Perlu perhatian",
  "marketplace.app.partialTitle": "{name} belum lengkap",
  "marketplace.app.partialDescription":
    "Beberapa aplikasi atau keahliannya belum diinstal. Hubungkan kembali untuk menginstalnya.",
  "marketplace.app.pausedTitle": "{name} dinonaktifkan",
  "marketplace.app.pausedDescription": "Agen tidak mendapat alat dari {name}. Hubungkan kembali untuk mengaktifkannya.",
  "marketplace.app.notConnected": "Tidak terhubung",
  "marketplace.app.paused": "Dijeda",
  "marketplace.app.custom": "Server MCP",
  "marketplace.app.githubTagline": "Repositori, isu, dan pull request",
  "marketplace.app.onePasswordTagline": "Masuk ke situs dengan data masuk yang Anda bagikan",
  "marketplace.app.slackTagline": "Sebutan dan pesan langsung di Slack",
  "marketplace.app.discordTagline": "Sebutan dan pesan langsung di Discord",
  "marketplace.app.telegramTagline": "Grup dan obrolan langsung di Telegram",
  "marketplace.app.whatsappTagline": "Obrolan pribadi Anda dan orang yang Anda izinkan di WhatsApp",
  "marketplace.app.bitwardenTagline": "Masuk ke situs dengan data masuk dari folder bersama",
  "marketplace.app.protonPassTagline": "Masuk ke situs dengan data masuk dari brankas bersama",
  "marketplace.xApp.title": "X",
  "marketplace.xApp.tagline": "Balas postingan di X dengan menyebut @openbot_ dan agen akan mengerjakannya",
  "marketplace.xApp.description":
    "X menambahkan satu agen, juga bernama X, ke server ini. Di X, balas postingan apa pun dan sebut @openbot_ beserta permintaan Anda, misalnya untuk meringkas, menerjemahkan, membuat draf balasan, menyimpan catatan, atau mengatur pengingat. Ekstensi OpenBot untuk Chrome membaca postingan dan mengirimkannya ke agen X. X memposting balasan Anda seperti biasa. Jawaban tersedia di obrolan X di OpenBot. Agen X tidak pernah memposting, menyukai, mengikuti, atau mengirim pesan di X.",
  "marketplace.xApp.developer": "OpenBot",
  "marketplace.xApp.notSetUp": "Belum disiapkan",
  "marketplace.xApp.setUp": "Siapkan",
  "marketplace.xApp.howTitle": "Cara kerja",
  "marketplace.xApp.howReplyTitle": "Balas di X.",
  "marketplace.xApp.howReply":
    "Balas postingan apa pun dan sebut @openbot_ beserta permintaan Anda, misalnya “@openbot_ ringkas ini”.",
  "marketplace.xApp.howSendTitle": "Ekstensi mengirimkannya.",
  "marketplace.xApp.howSend":
    "OpenBot untuk Chrome membaca postingan dan postingan di atasnya, lalu mengirimkannya ke agen X. X memposting balasan Anda seperti biasa.",
  "marketplace.xApp.howWorkTitle": "X mengerjakan tugasnya.",
  "marketplace.xApp.howWork":
    "Jawaban tersedia di obrolan X di OpenBot. Tidak ada konten dari OpenBot yang muncul di X.",
  "marketplace.xApp.agentTitle": "Agen",
  "marketplace.xApp.agentDescription": "X menjawab setiap postingan yang Anda kirim dari X dalam obrolannya sendiri.",
  "marketplace.xApp.extensionTitle": "Di Chrome",
  "marketplace.xApp.extensionDescription": "X hanya berfungsi melalui ekstensi OpenBot untuk Chrome.",
  "marketplace.xApp.extensionName": "OpenBot untuk Chrome",
  "marketplace.xApp.extensionNote":
    "Buka panel sampingnya dan masuk ke server ini. Ekstensi hanya membaca postingan saat Anda membalas dengan menyebut @openbot_.",
  "marketplace.xApp.getExtension": "Unduh ekstensi",
  "marketplace.xApp.stepExtension": "Ekstensi",
  "marketplace.xApp.stepAgent": "Agen",
  "marketplace.xApp.next": "Berikutnya",
  "marketplace.xApp.extensionStepTitle": "Tambahkan OpenBot ke Chrome",
  "marketplace.xApp.extensionStepDescription":
    "Ekstensi membaca postingan di X saat Anda membalas dengan menyebut @openbot_, lalu mengirimkannya ke server ini.",
  "marketplace.xApp.extensionStepStore": "Buka halaman OpenBot di Chrome Web Store",
  "marketplace.xApp.extensionStepAdd": "Klik Tambahkan ke Chrome",
  "marketplace.xApp.extensionStepSignIn": "Buka panel samping OpenBot dan masuk ke server ini",
  "marketplace.xApp.agentStepTitle": "Tambah agen X",
  "marketplace.xApp.agentStepDescription":
    "X menerima postingan yang Anda kirim dari X. OpenBot menambahkan agen ini ke server.",
  "marketplace.xApp.agentDoesReceive": "Menerima tiap postingan di X yang Anda balas dengan menyebut @openbot_",
  "marketplace.xApp.agentDoesWork":
    "Meringkas, menerjemahkan, menyusun draf balasan, menyimpan catatan, dan mengatur pengingat",
  "marketplace.xApp.agentDoesNoPost": "Tidak pernah memposting di X. Jawaban tersedia di obrolannya",
  "marketplace.xApp.addAgent": "Tambah agen",
  "marketplace.xApp.doneTitle": "X siap",
  "marketplace.xApp.doneDescription": "Balas postingan di X dan sebut @openbot_. Jawaban tersedia di obrolan X.",
  "marketplace.app.onePasswordCategory": "Pengelolaan Data Masuk dan Kredensial",
  "marketplace.app.yourApps": "Aplikasi Anda",
  "marketplace.app.off": "Nonaktif",
  "marketplace.app.addCustom": "Tambah khusus",
  "marketplace.app.server": "Server",
  "marketplace.app.command": "Perintah",
  "marketplace.app.address": "Alamat",
  "marketplace.app.disconnect.title": "Putuskan koneksi {name}",
  "marketplace.app.disconnect.description":
    "Hapus {name} dan keahliannya dari komputer ini. Anda dapat menghubungkannya kembali nanti.",
  "marketplace.app.disconnect.action": "Putuskan koneksi",
  "marketplace.app.remove.title": "Hapus server",
  "marketplace.app.remove.description": "Agen Anda tidak dapat lagi menggunakan server ini. Pengaturannya dihapus.",
  "marketplace.app.remove.action": "Hapus",
  "marketplace.app.remove.confirmTitle": "Hapus {name}?",
  "marketplace.app.remove.keep": "Pertahankan",
  "marketplace.app.replace.title": "Ganti {server}?",
  "marketplace.app.replace.description":
    "Anda sudah memiliki server bernama {server}, tetapi server itu bukan {name}. Ganti dengan {name}? Alamat dan kunci tersimpannya akan dihapus.",
  "marketplace.app.replace.action": "Ganti",
  "marketplace.app.connection": "Koneksi",
  "marketplace.app.access.use": "Dapat menggunakan",
  "marketplace.app.access.noAgents": "Tidak ada agen",
  "marketplace.app.access.agentsOf": "Agen yang dapat menggunakan {name}",
  "marketplace.app.access.chooseAgents": "{name}: {summary}. Pilih agen",
  "marketplace.app.access.level": "Akses {role} ke {name}",
  "marketplace.app.setup.account": "Masuk dengan akun {name} Anda di browser.",
  "marketplace.app.setup.key": "Memerlukan kunci API dari akun {name} Anda.",
  "marketplace.app.setup.keySaved": "{field} disimpan di {host}.",
  "marketplace.app.account.removeDescription": "OpenBot menghapus data masuk akun ini di {host}.",
  "marketplace.app.setup.desktop": "Berjalan di aplikasi desktop {name} di {address}.",
  "marketplace.app.setup.desktopConnected": "Terhubung ke {address}.",
  "marketplace.app.setup.open": "Tidak perlu masuk atau menggunakan kunci.",
  "marketplace.app.blocked.update":
    "{host} menjalankan OpenBot versi lama yang tidak dapat menghubungkan aplikasi. Perbarui OpenBot di {host} atau minta pemiliknya memperbarui OpenBot.",
  "marketplace.app.blocked.member":
    "Hanya pemilik atau admin {host} yang dapat menghubungkan aplikasi di sana. Minta salah satu dari mereka menghubungkan {name} atau memperbarui OpenBot di {host} agar anggota dapat menghubungkan aplikasi.",
  "marketplace.app.blocked.mac": "{name} hanya berfungsi di Mac yang menjalankan OpenBot.",
  "marketplace.app.connectAgain": "Hubungkan kembali",
  "marketplace.app.automation.askOnInstall": "Minta akses ke macOS saat instalasi",
  "marketplace.app.automation.title": "Akses ke aplikasi Apple",
  "marketplace.app.automation.description":
    "macOS menampilkan satu permintaan untuk setiap aplikasi. Aplikasi yang tertutup akan terbuka sebentar, lalu tertutup kembali.",
  "marketplace.app.automation.request": "Minta akses",
  "marketplace.app.automation.allowed": "OpenBot kini dapat mengendalikan semua aplikasi Apple.",
  "marketplace.app.automation.refused":
    "macOS tidak memberikan akses ke {apps}. Izinkan OpenBot di Pengaturan Sistem › Privasi & Keamanan › Otomatisasi.",
  "marketplace.app.automation.failed": "OpenBot tidak dapat meminta akses ke {apps} dari macOS. Coba lagi.",
  "marketplace.app.automation.app.calendar": "Kalender",
  "marketplace.app.automation.app.contacts": "Kontak",
  "marketplace.app.automation.app.mail": "Surat",
  "marketplace.app.automation.app.notes": "Catatan",
  "marketplace.app.automation.app.reminders": "Pengingat",
  "marketplace.app.automation.app.messages": "Pesan",
  "marketplace.app.automation.app.safari": "Safari",
  "marketplace.app.signInTitle": "Masuk lagi ke {name}",
  "marketplace.app.signInDescription":
    "{name} menolak data masuk tersimpan. Agen Anda tidak dapat menggunakannya hingga Anda masuk lagi.",
  "marketplace.plugin.aave.tagline": "Data dan transaksi Aave",
  "marketplace.plugin.aave.description":
    "Aave membantu pengguna menelusuri pasar Aave V3 dan V4 secara langsung, meninjau posisi dompet dan tata kelola DAO, menyimulasikan pinjaman, serta menyiapkan transaksi tanpa menyerahkan kendali atas aset. Setiap transaksi dikembalikan tanpa tanda tangan. Plugin membaca data pasar dan menyusun panggilan, sedangkan pengguna tetap mengendalikan dompet.",
  "marketplace.plugin.aave.app":
    "Pasar V3 dan V4 terkini, posisi dompet, tata kelola DAO, dan transaksi yang disiapkan melalui satu server MCP.",
  "marketplace.plugin.aave.prompt.stablecoinYield":
    "Di mana saya bisa mendapatkan imbal hasil stablecoin tertinggi di Aave saat ini?",
  "marketplace.plugin.aave.prompt.usdcRates":
    "Mana yang memberi imbal hasil USDC lebih tinggi saat ini di Ethereum, Aave V3 atau V4?",
  "marketplace.plugin.aave.prompt.healthFactor":
    "Berapa faktor kesehatan 0x0a42b2f3a0d54157dbd7cc346335a4f1909fc02c dan seberapa dekat posisinya dengan likuidasi?",
  "marketplace.plugin.t3Code.tagline": "Mulai dan pantau utas T3 Code",
  "marketplace.plugin.t3Code.description":
    "Izinkan agen memulai utas T3 Code di proyek Anda, menunggu hingga selesai, dan membaca hasilnya. T3 Code menentukan izin OpenBot: Hanya baca, Diawasi, atau Akses penuh.",
  "marketplace.plugin.t3Code.app": "Utas, proyek, dan model di lingkungan T3 Code.",
  "marketplace.plugin.t3Code.prompt.launch":
    "Mulai utas T3 Code di proyek saya untuk memperbaiki pengujian yang gagal.",
  "marketplace.plugin.t3Code.prompt.wait":
    "Tunggu hingga utas T3 Code saya selesai dan beri tahu saya utas mana yang perlu dibalas.",
  "marketplace.plugin.t3Code.prompt.list": "Utas T3 Code mana yang sedang berjalan?",
  "marketplace.t3Code.steps": "Langkah",
  "marketplace.t3Code.step.where": "Lokasi eksekusi",
  "marketplace.t3Code.step.signIn": "Masuk",
  "marketplace.t3Code.step.agents": "Agen",
  "marketplace.t3Code.where.title": "Di mana T3 Code berjalan?",
  "marketplace.t3Code.where.description": "OpenBot terhubung ke server MCP milik T3 Code tersebut.",
  "marketplace.t3Code.where.choice": "Lokasi T3 Code berjalan",
  "marketplace.t3Code.where.here": "Komputer ini",
  "marketplace.t3Code.where.server": "Server {name}",
  "marketplace.t3Code.where.found": "Ditemukan",
  "marketplace.t3Code.where.looking": "Mencari",
  "marketplace.t3Code.where.notRunning": "Tidak berjalan",
  "marketplace.t3Code.where.foundHint": "{address} · versi {version}",
  "marketplace.t3Code.where.notRunningHint": "Buka T3 Code di komputer ini untuk menggunakannya di sini.",
  "marketplace.t3Code.where.notRunningServerHint": "Jalankan T3 Code di {name} untuk menggunakannya di sana.",
  "marketplace.t3Code.where.other": "Komputer lain",
  "marketplace.t3Code.where.otherHint": "Gunakan URL MCP dari T3 Code › Settings › Sharing & access.",
  "marketplace.t3Code.where.address": "URL MCP",
  "marketplace.t3Code.where.invalid": "Tempel URL MCP yang ditampilkan T3 Code.",
  "marketplace.t3Code.where.notSecure":
    "Proses masuk memerlukan alamat https. Aktifkan T3 Connect di T3 Code dan gunakan URL MCP-nya.",
  "marketplace.t3Code.agents.title": "Pilih agen yang menggunakan T3 Code",
  "marketplace.t3Code.agents.description":
    "Hanya agen ini yang mendapat alat T3 Code. Anda dapat mengubahnya nanti di halaman ini.",
  "marketplace.t3Code.agents.label": "Agen yang dapat menggunakan T3 Code",
  "marketplace.plugin.canva.tagline": "Desain, aset, dan ekspor",
  "marketplace.plugin.canva.description":
    "Dengan Canva, pengguna dapat membuat dan mengedit desain lewat deskripsi, menelusuri pustaka desain sendiri, mengunggah dan menata aset, mengekspor sesuai format saluran, serta memberi komentar langsung di desain. Setiap pengguna masuk ke akun Canva sendiri. Agen memiliki kemampuan yang sama dengan akun tersebut.",
  "marketplace.plugin.canva.app":
    "Pembuatan dan pengeditan desain, pencarian pustaka, pengelolaan aset dan merek, ekspor, serta komentar melalui satu server MCP.",
  "marketplace.plugin.canva.prompt.recentDesign": "Tampilkan desain Canva yang terakhir saya edit.",
  "marketplace.plugin.canva.prompt.socialResize":
    "Sesuaikan ukuran poster peluncuran saya untuk Instagram dan ekspor kedua versi sebagai PNG.",
  "marketplace.plugin.canva.prompt.deckFromNotes": "Ubah catatan rilis ini menjadi presentasi Canva enam slide.",
  "marketplace.plugin.linear.tagline": "Isu dan penentuan prioritas proyek",
  "marketplace.plugin.linear.description":
    "Linear memungkinkan agen membuat daftar isu yang ditugaskan, menentukan prioritas backlog, memperbarui status, dan membuat draf isu baru di ruang kerja akun yang sedang digunakan. Setiap pengguna masuk ke akun Linear sendiri melalui browser.",
  "marketplace.plugin.linear.app":
    "Pencarian isu, penentuan prioritas, pembaruan status, dan pembuatan isu melalui server MCP Linear dengan proses masuk di browser.",
  "marketplace.plugin.linear.prompt.myWeek": "Apa saja tugas saya minggu ini?",
  "marketplace.plugin.linear.prompt.backlog":
    "Tinjau prioritas backlog. Mana yang sudah lama tidak diperbarui, terhambat, atau belum memiliki penanggung jawab?",
  "marketplace.plugin.linear.prompt.newIssue":
    "Buat laporan masalah aplikasi yang berhenti di antrean sinkronisasi beserta langkah untuk memunculkannya kembali.",
  "marketplace.plugin.notion.tagline": "Dokumen dan basis pengetahuan",
  "marketplace.plugin.notion.description":
    "Notion memungkinkan agen membaca dan menulis halaman, menelusuri ruang kerja, serta menyimpan catatan rapat dan spesifikasi di tempat tim biasa bekerja. Setiap pengguna masuk ke akun Notion sendiri melalui browser.",
  "marketplace.plugin.notion.app":
    "Pencarian, pembacaan, dan penulisan halaman serta navigasi ruang kerja melalui server MCP Notion dengan proses masuk di browser.",
  "marketplace.plugin.notion.prompt.findSpec":
    "Cari spesifikasi peluncuran saat ini dan ringkas pertanyaan yang belum terjawab.",
  "marketplace.plugin.notion.prompt.meetingNotes": "Ubah poin ini menjadi catatan rapat terstruktur di ruang tim saya.",
  "marketplace.plugin.notion.prompt.updateDoc": "Perbarui dokumen orientasi dengan daftar periksa rilis baru.",
  "marketplace.plugin.cobrain.tagline": "Memori bersama untuk agen AI Anda",
  "marketplace.plugin.cobrain.description":
    "Cobrain adalah memori Markdown yang dapat dibaca dan ditulis oleh setiap AI yang Anda hubungkan. Agen memuat konteks klien atau proyek sebelum bekerja, mencari catatan dan keputusan sebelumnya, serta menyimpan hal yang dipelajari agar utas berikutnya dapat melanjutkan pekerjaan terakhir. Setiap pengguna masuk ke akun Cobrain sendiri.",
  "marketplace.plugin.cobrain.app":
    "Baca, cari, dan tulis catatan di pusat memori Cobrain Anda melalui satu server MCP.",
  "marketplace.plugin.cobrain.prompt.startSession": "Muat konteks Cobrain saya untuk proyek ini sebelum kita mulai.",
  "marketplace.plugin.cobrain.prompt.searchDecision": "Cari keputusan tentang harga di catatan Cobrain saya.",
  "marketplace.plugin.cobrain.prompt.saveNote":
    "Simpan catatan di Cobrain tentang pekerjaan kita hari ini dan yang masih tersisa.",
  "marketplace.plugin.honcho.tagline": "Memori Anda di berbagai alat AI",
  "marketplace.plugin.honcho.description":
    "Honcho dari Plastic Labs memberi agen memori jangka panjang tentang Anda yang dapat digunakan bersama oleh alat AI lain yang Anda hubungkan. Agen menyimpan hal yang dipelajari, lalu Honcho menganalisisnya untuk memodelkan preferensi, tujuan, dan cara kerja Anda. Agen mengajukan pertanyaan kepada Honcho sebelum mulai. Agen OpenBot juga tetap memiliki memori sendiri. Memori Honcho dapat Anda gunakan di alat lain. Pesan yang disimpan agen dikirim ke akun Honcho Anda.",
  "marketplace.plugin.honcho.app":
    "Simpan dan telusuri memori jangka panjang di ruang kerja Honcho melalui satu server MCP.",
  "marketplace.plugin.honcho.prompt.recall":
    "Sebelum mulai, tanyakan kepada Honcho apa yang diketahuinya tentang cara kerja yang saya sukai.",
  "marketplace.plugin.honcho.prompt.save": "Simpan keputusan dari utas ini ke Honcho.",
  "marketplace.plugin.honcho.prompt.preferences":
    "Apa kata Honcho tentang gaya tulisan saya? Gunakan gaya itu untuk draf ini.",
  "marketplace.plugin.honcho.hint.apiKey": "Buat kunci di app.honcho.dev.",
  "marketplace.plugin.hindsight.tagline": "Memori yang terus belajar",
  "marketplace.plugin.hindsight.description":
    "Hindsight dari Vectorize memberi agen memori jangka panjang di Hindsight Cloud. Agen menyimpan fakta dan peristiwa, mengingatnya berdasarkan makna, waktu, dan entitas, serta menelaahnya untuk membentuk model mental. Memori disimpan di bank. Agen dapat membuat bank untuk tiap proyek atau orang. Agen OpenBot juga menyimpan memori sendiri. Memori Hindsight dapat digunakan bersama oleh alat AI lain yang Anda hubungkan. Informasi yang disimpan agen dikirim ke akun Hindsight Cloud Anda.",
  "marketplace.plugin.hindsight.app":
    "Simpan, ingat kembali, dan telaah memori di bank Hindsight Cloud Anda melalui satu server MCP.",
  "marketplace.plugin.hindsight.prompt.recall":
    "Sebelum mulai, cari di Hindsight apa yang kita ketahui tentang proyek ini.",
  "marketplace.plugin.hindsight.prompt.retain":
    "Simpan keputusan dan pertanyaan yang belum terjawab dari utas ini di Hindsight.",
  "marketplace.plugin.hindsight.prompt.reflect":
    "Telaah memori Hindsight saya. Pola apa yang terlihat dari pekerjaan saya bulan lalu?",
  "marketplace.plugin.hindsight.hint.apiKey": "Buat kunci di halaman Connect di Hindsight Cloud.",
  "marketplace.plugin.figma.tagline": "Desain dan prototipe",
  "marketplace.plugin.figma.description":
    "Figma memungkinkan agen membaca file desain, memeriksa komponen, gaya, dan variabel, serta menyerahkan spesifikasi produksi kepada pengembang. Koneksi menggunakan server MCP di aplikasi desktop Figma pada komputer ini. Saat ini server hanya dapat membaca desain. Dukungan penulisan sedang dikembangkan.",
  "marketplace.plugin.figma.app":
    "Konteks desain, metadata, variabel, dan tangkapan layar melalui server MCP di aplikasi desktop Figma. Saat ini hanya baca.",
  "marketplace.plugin.figma.prompt.handoff":
    "Siapkan file pembayaran untuk pengembang. Buat daftar layar, komponen, dan gaya.",
  "marketplace.plugin.figma.prompt.audit": "Periksa ketidakkonsistenan jarak dan penggunaan warna di file ini.",
  "marketplace.plugin.figma.prompt.assets": "Ekstrak ikon pemasaran dalam ukuran 2x untuk paket aplikasi.",
  "marketplace.plugin.paper.tagline": "Memakai Paper Desktop",
  "marketplace.plugin.paper.description":
    "Paper memungkinkan agen membaca dan menulis file desain yang terbuka di Paper Desktop. Agen dapat memeriksa artboard, pilihan, gaya hasil komputasi, JSX, dan token, serta membuat atau mengubah bingkai, teks, dan gaya. Instal Paper Desktop, jalankan sekali, dan buka file sebelum mulai. OpenBot menjalankan CLI Paper yang diinstal oleh Paper Desktop. Paper tidak memerlukan kunci. Alat tulis mengubah file yang terbuka, jadi tinjau setiap perubahan sebelum menyetujuinya.",
  "marketplace.plugin.paper.app":
    "Membaca dan menulis file yang terbuka di Paper Desktop melalui server MCP lokal yang dihubungkan oleh CLI Paper. Harus ada file yang terbuka di Paper Desktop.",
  "marketplace.plugin.paper.prompt.implement":
    "Terapkan bingkai Paper yang dipilih dalam basis kode ini sesuai konvensi kode kita.",
  "marketplace.plugin.paper.prompt.codeToDesign":
    "Gunakan gaya dalam repositori ini dan buat desain halaman pengaturan di Paper.",
  "marketplace.plugin.paper.prompt.tokens":
    "Buat daftar token desain di file Paper yang terbuka dan bandingkan dengan tema kita.",
  "marketplace.plugin.paperCloud.tagline": "Tanpa Paper Desktop",
  "marketplace.plugin.paperCloud.description":
    "Paper memungkinkan agen membaca dan menulis file desain Paper Anda. Agen dapat memeriksa artboard, pilihan, gaya hasil komputasi, JSX, dan token, serta membuat atau mengubah bingkai, teks, dan gaya. Masuk dengan akun Paper Anda. OpenBot terhubung ke server MCP jarak jauh Paper, jadi Anda tidak memerlukan Paper Desktop, juga saat agen Anda berjalan di server. Paper menyebut server ini akses awal. Alat tulis mengubah file Anda, jadi tinjau setiap perubahan sebelum menyetujuinya.",
  "marketplace.plugin.paperCloud.app":
    "Membaca dan menulis file Paper Anda melalui server MCP jarak jauh Paper. Setiap pengguna masuk ke akun Paper sendiri.",
  "marketplace.plugin.paperCloud.prompt.tokens":
    "Buat daftar token desain di file Paper saya dan bandingkan dengan tema kita.",
  "marketplace.plugin.higgsfield.tagline": "Gambar, video, dan audio AI",
  "marketplace.plugin.higgsfield.description":
    "Higgsfield memungkinkan agen membuat gambar, video, karakter, dan audio dengan model Higgsfield seperti Seedance, Kling, Veo, dan MiniMax Hailuo, memeriksa saldo kredit, serta menjelajahi Pustaka Aset. Hasilnya disimpan di Higgsfield Assets milik pengguna. Setiap pengguna masuk ke akun Higgsfield sendiri melalui browser. Setiap pembuatan menggunakan kredit akun tersebut sesuai tarif standar, termasuk pada paket tanpa batas.",
  "marketplace.plugin.higgsfield.app":
    "Pembuatan gambar, video, dan audio, karakter, kredit, serta aset melalui server MCP Higgsfield dengan proses masuk di browser.",
  "marketplace.plugin.higgsfield.prompt.credits": "Berapa sisa kredit Higgsfield saya?",
  "marketplace.plugin.higgsfield.prompt.productShot":
    "Buat foto produk cangkir keramik di atas meja kayu dengan Higgsfield.",
  "marketplace.plugin.higgsfield.prompt.clip":
    "Buat video ombak saat matahari terbenam selama 5 detik dengan Higgsfield.",
  "marketplace.plugin.sunra.tagline": "Gambar, video, audio, dan 3D AI",
  "marketplace.plugin.sunra.description":
    "Sunra memungkinkan agen membuat gambar, video, audio, dan model 3D dengan model seperti GPT Image, Nano Banana, Seedream, FLUX, Seedance, Kling, dan Veo, memeriksa saldo kredit, serta membaca hasilnya. Hasil masuk ke proyek di akun Sunra pengguna. Setiap pengguna masuk ke akun Sunra sendiri melalui browser. Sunra memberi tahu biaya setiap pembuatan terlebih dahulu dan baru menggunakan kredit akun tersebut setelah dikonfirmasi.",
  "marketplace.plugin.sunra.app":
    "Pembuatan gambar, video, audio, dan 3D, kredit, serta hasil melalui server MCP Sunra dengan proses masuk di browser.",
  "marketplace.plugin.sunra.prompt.balance": "Berapa sisa kredit Sunra saya?",
  "marketplace.plugin.sunra.prompt.poster": "Buat poster vertikal pasar malam saat hujan dengan Sunra.",
  "marketplace.plugin.sunra.prompt.clip":
    "Buat video perahu kertas di sungai selama 5 detik dengan Sunra. Beri tahu biayanya dahulu.",
  "marketplace.plugin.elevenlabs.tagline": "Ucapan, suara, dan agen suara",
  "marketplace.plugin.elevenlabs.description":
    "ElevenLabs memungkinkan agen mengubah teks menjadi ucapan, menggunakan koleksi suara, serta membuat, menguji, dan meninjau agen suara ElevenLabs beserta percakapannya. Audio yang dihasilkan tersedia melalui tautan unduhan yang berlaku singkat. Setiap pengguna masuk ke akun ElevenLabs sendiri melalui browser. Tiap pembuatan menggunakan kredit akun tersebut.",
  "marketplace.plugin.elevenlabs.app":
    "Konversi teks ke ucapan, suara, dan pengelolaan agen suara melalui server MCP ElevenLabs dengan proses masuk di browser.",
  "marketplace.plugin.elevenlabs.prompt.speech":
    "Bacakan paragraf ini dengan suara ElevenLabs yang tenang dan berikan audionya.",
  "marketplace.plugin.elevenlabs.prompt.agents":
    "Buat daftar agen suara ElevenLabs saya beserta suara yang digunakan tiap agen.",
  "marketplace.plugin.elevenlabs.prompt.conversations":
    "Ringkas sepuluh percakapan terakhir agen suara layanan pelanggan saya.",
  "marketplace.plugin.appleApps.tagline": "Mail, Kalender, dan lainnya di Mac Anda",
  "marketplace.plugin.appleApps.description":
    "Aplikasi Apple memungkinkan agen menggunakan Mail, Kalender, Kontak, Pengingat, Catatan, Pesan, dan Safari di Mac ini. Fitur ini hanya berfungsi di macOS. OpenBot menjalankan mcp-icloud, server komunitas yang tidak dibuat oleh Apple maupun OpenBot. Server mengendalikan aplikasi melalui AppleScript di komputer ini tanpa memerlukan akun atau kunci. Saat instalasi, OpenBot dapat meminta akses ke semua aplikasi ini sekaligus dari macOS, dengan satu permintaan untuk tiap aplikasi. Jika tidak, macOS akan meminta izin saat agen pertama kali menggunakan aplikasi. Untuk mengubahnya nanti, buka Pengaturan Sistem › Privasi & Keamanan › Otomatisasi. Agen dapat mengirim email dan iMessage, serta mengubah atau menghapus acara, kontak, dan pengingat. Tinjau tiap perubahan sebelum menyetujuinya. Data yang dibaca alat, seperti isi email, dikirim ke penyedia model agen.",
  "marketplace.plugin.appleApps.app":
    "Mail, Kalender, Kontak, Pengingat, Catatan, Pesan, dan Safari melalui server mcp-icloud lokal. Memerlukan macOS dan akses Otomatisasi.",
  "marketplace.plugin.appleApps.prompt.unread": "Ringkas email hari ini yang belum saya baca di Apple Mail.",
  "marketplace.plugin.appleApps.prompt.today": "Apa agenda saya di Kalender Apple hari ini dan besok?",
  "marketplace.plugin.appleApps.prompt.schedule":
    "Cari email terbaru tentang rapat proyek dan tambahkan rapat ke kalender saya.",
  "marketplace.plugin.sentry.tagline": "Analisis kesalahan dan kegagalan aplikasi",
  "marketplace.plugin.sentry.description":
    "Sentry memungkinkan agen mencari kesalahan terbaru, memeriksa jejak tumpukan dan rilis yang terdampak, serta merangkum masalah setelah penerapan. Setiap pengguna masuk ke akun Sentry sendiri melalui browser.",
  "marketplace.plugin.sentry.app":
    "Pencarian kesalahan, pemeriksaan isu, dan kondisi rilis melalui server MCP Sentry dengan proses masuk di browser.",
  "marketplace.plugin.sentry.prompt.newErrors": "Kesalahan baru apa yang muncul sejak penerapan kemarin?",
  "marketplace.plugin.sentry.prompt.topCrash":
    "Jelaskan penyebab aplikasi paling sering berhenti di proyek seluler dan kemungkinan pemicunya.",
  "marketplace.plugin.sentry.prompt.releaseHealth":
    "Bagaimana kondisi rilis saat ini dibandingkan dengan rilis sebelumnya?",
  "marketplace.plugin.gitlab.tagline": "Isu, merge request, dan pipeline",
  "marketplace.plugin.gitlab.description":
    "GitLab memungkinkan agen menelusuri proyek, membaca dan membuat isu, meninjau dan memperbarui merge request, membaca file dan commit repositori, serta memeriksa pipeline dan tugas CI di GitLab.com. Setiap pengguna masuk ke akun GitLab sendiri melalui browser. Agen mendapat izin yang sama dengan pengguna, termasuk mengirim commit, mengubah isu dan merge request, serta menggabungkan perubahan. Untuk GitLab yang Anda kelola sendiri, tambahkan server MCP dengan alamat GitLab Anda diikuti /api/v4/mcp di pengaturan server MCP, lalu masuk di sana.",
  "marketplace.plugin.gitlab.app":
    "Proyek, isu, merge request, repositori, dan pipeline CI melalui server MCP GitLab dengan proses masuk di browser.",
  "marketplace.plugin.gitlab.prompt.reviewQueue": "Merge request mana yang menunggu tinjauan saya?",
  "marketplace.plugin.gitlab.prompt.failedPipeline": "Mengapa pipeline terakhir di cabang bawaan gagal?",
  "marketplace.plugin.gitlab.prompt.newIssue":
    "Buat laporan masalah aplikasi yang berhenti di antrean sinkronisasi beserta langkah untuk memunculkannya kembali.",
  "marketplace.plugin.vercel.tagline": "Penerapan, log build, dan proyek",
  "marketplace.plugin.vercel.description":
    "Vercel memungkinkan agen menampilkan daftar proyek dan penerapan terbaru, membaca log build dan runtime, serta mencari penyebab kegagalan build. Setiap pengguna masuk ke akun Vercel sendiri melalui browser dan memilih tim yang dapat digunakan agen. Di tim tersebut, agen memiliki hak yang sama dengan akun pengguna. Agen juga dapat mengubah variabel lingkungan, domain, catatan DNS, dan penerapan, serta membeli domain.",
  "marketplace.plugin.vercel.app":
    "Proyek, penerapan, log build, dan log runtime melalui server MCP Vercel dengan proses masuk di browser.",
  "marketplace.plugin.vercel.prompt.failedBuild": "Mengapa penerapan produksi terakhir gagal?",
  "marketplace.plugin.vercel.prompt.recentDeployments": "Buat daftar penerapan hari ini beserta statusnya.",
  "marketplace.plugin.vercel.prompt.runtimeErrors":
    "Rute mana yang mengalami kesalahan runtime dalam satu jam terakhir?",
  "marketplace.plugin.cloudflare.tagline": "Workers, DNS, penyimpanan, dan log",
  "marketplace.plugin.cloudflare.description":
    "Cloudflare memungkinkan agen menampilkan dan mengelola Workers, catatan DNS, R2, D1, dan KV melalui API Cloudflare, menjalankan kueri log Workers, serta menelusuri dokumentasi Cloudflare. Setiap pengguna masuk ke akun Cloudflare sendiri melalui browser. Di halaman persetujuan Cloudflare, pilih Read only. Opsi bawaan Minimal tidak mengizinkan agen melihat Workers, log, atau catatan DNS. Dengan izin tulis, agen dapat menerapkan dan menghapus Workers, mengubah catatan DNS, dan mengubah pengaturan akun lainnya.",
  "marketplace.plugin.cloudflare.app":
    "Workers, DNS, penyimpanan, dan log melalui server MCP API Cloudflare dengan proses masuk di browser.",
  "marketplace.plugin.cloudflare.prompt.workers": "Worker apa saja yang diterapkan di akun Cloudflare saya?",
  "marketplace.plugin.cloudflare.prompt.errors":
    "Cloudflare Workers mana yang mencatat kesalahan dalam satu jam terakhir?",
  "marketplace.plugin.cloudflare.prompt.dns": "Buat daftar catatan DNS tiap zona di akun Cloudflare saya.",
  "marketplace.plugin.supabase.tagline": "Basis data, log, dan fungsi edge",
  "marketplace.plugin.supabase.description":
    "Supabase memungkinkan agen menampilkan daftar proyek, menjalankan SQL, membaca skema tabel dan log, memeriksa saran keamanan dan kinerja, mengelola fungsi edge dan cabang, serta menelusuri dokumentasi Supabase. Setiap pengguna masuk ke akun Supabase sendiri melalui browser dan memilih organisasi. Agen mendapat akses penuh. Agen dapat menjalankan SQL yang mengubah atau menghapus data, menerapkan migrasi, menerapkan fungsi edge, serta membuat atau menjeda proyek.",
  "marketplace.plugin.supabase.app":
    "Basis data, log, dan fungsi edge melalui server MCP Supabase dengan proses masuk di browser.",
  "marketplace.plugin.supabase.prompt.projects": "Proyek apa saja yang ada di organisasi Supabase saya?",
  "marketplace.plugin.supabase.prompt.tables": "Buat daftar tabel dan kolom basis data Supabase saya.",
  "marketplace.plugin.supabase.prompt.errors":
    "Kesalahan apa yang dicatat proyek Supabase saya dalam satu jam terakhir?",
  "marketplace.plugin.context7.tagline": "Dokumentasi pustaka terkini",
  "marketplace.plugin.context7.description":
    "Context7 mengambil dokumentasi dan referensi API terbaru untuk pustaka dan kerangka kerja agar jawaban sesuai dengan versi yang benar-benar digunakan proyek. Tidak perlu akun atau kunci.",
  "marketplace.plugin.context7.app":
    "Pencarian dokumentasi pustaka terkini melalui server MCP Context7 tanpa perlu masuk.",
  "marketplace.plugin.context7.prompt.apiCheck":
    "Apa API terkini untuk daftar tervirtualisasi dalam kerangka kerja ini?",
  "marketplace.plugin.context7.prompt.migrate": "Apa yang berubah dari v2 ke v3 pada router ini?",
  "marketplace.plugin.context7.prompt.example": "Tampilkan contoh terbaru unggahan file dengan autentikasi.",
  "marketplace.plugin.stripe.tagline": "Tinjauan pembayaran dan tagihan",
  "marketplace.plugin.stripe.description":
    "Stripe memungkinkan agen mencari pembayaran, pelanggan, dan faktur serta menyusun draf tautan pembayaran di akun yang dapat diakses pengguna yang masuk. Setiap pengguna masuk ke akun Stripe sendiri melalui browser.",
  "marketplace.plugin.stripe.app":
    "Pencarian pembayaran, pelanggan, dan faktur melalui server MCP Stripe dengan proses masuk di browser.",
  "marketplace.plugin.stripe.prompt.payment": "Cari pembayaran ini dan jelaskan penyebab kegagalannya.",
  "marketplace.plugin.stripe.prompt.customer": "Ringkas faktur dan saldo terutang pelanggan ini.",
  "marketplace.plugin.stripe.prompt.link": "Siapkan draf tautan pembayaran untuk paket Pro seharga 49 per bulan.",
  "marketplace.plugin.revenuecat.tagline": "Langganan, produk, dan halaman berlangganan",
  "marketplace.plugin.revenuecat.description":
    "RevenueCat memungkinkan agen membaca dan mengubah konfigurasi langganan dalam aplikasi Anda, termasuk aplikasi, produk, hak akses, penawaran, paket, halaman berlangganan, dan eksperimen. Agen juga dapat mencari pelanggan dan pembelian mereka serta membaca grafik dan metrik. Kunci API rahasia RevenueCat dikirim dalam satu header Authorization. Kunci ini menjangkau satu proyek. Dengan kunci hanya baca, agen hanya dapat membaca. Dengan kunci tulis, agen dapat mengirim produk ke App Store untuk ditinjau, memberikan hak akses kepada pelanggan, serta menghapus paket, aturan penargetan, dan webhook.",
  "marketplace.plugin.revenuecat.app":
    "Produk, hak akses, penawaran, halaman berlangganan, dan metrik melalui server MCP RevenueCat dengan kunci API rahasia.",
  "marketplace.plugin.revenuecat.prompt.offerings": "Penawaran dan paket apa saja yang ada di proyek RevenueCat saya?",
  "marketplace.plugin.revenuecat.prompt.revenue":
    "Bagaimana perubahan pendapatan dan langganan aktif saya di RevenueCat bulan ini?",
  "marketplace.plugin.revenuecat.prompt.customer":
    "Hak akses apa saja yang dimiliki pelanggan RevenueCat ini dan kapan berakhir?",
  "marketplace.plugin.revenuecat.hint.apiKey":
    "Di dasbor RevenueCat, buka API keys di proyek Anda dan buat kunci API rahasia. Kunci hanya baca cukup untuk melihat data.",
  "marketplace.plugin.posthog.tagline": "Analitik produk dan penanda fitur",
  "marketplace.plugin.posthog.description":
    "PostHog memungkinkan agen menjalankan kueri peristiwa dan corong konversi, memeriksa penanda fitur, serta merangkum perubahan setelah rilis. Kunci API pribadi dari pengaturan proyek dikirim dalam satu header Authorization.",
  "marketplace.plugin.posthog.app":
    "Akses ke peristiwa, corong konversi, dan penanda fitur melalui server MCP PostHog dengan kunci API pribadi.",
  "marketplace.plugin.posthog.prompt.funnel": "Bagaimana corong konversi pendaftaran selama 14 hari terakhir?",
  "marketplace.plugin.posthog.prompt.flag": "Penanda fitur apa yang aktif untuk pengguna ini?",
  "marketplace.plugin.posthog.prompt.release": "Apakah tingkat aktivasi berubah setelah rilis minggu lalu?",
  "marketplace.plugin.airtable.tagline": "Basis dan rekaman",
  "marketplace.plugin.airtable.description":
    "Airtable memungkinkan agen membuat daftar basis, membaca dan memperbarui rekaman, serta merangkum isi tabel. Kunci API dari halaman akun dikirim ke server lokal sebagai satu variabel lingkungan.",
  "marketplace.plugin.airtable.app":
    "Daftar basis dan akses rekaman melalui server MCP lokal dengan kunci API Airtable.",
  "marketplace.plugin.airtable.prompt.bases": "Basis mana saja yang dapat saya akses?",
  "marketplace.plugin.airtable.prompt.records": "Ringkas tabel pelacakan peluncuran.",
  "marketplace.plugin.airtable.prompt.update": "Tandai fitur yang sudah dirilis sebagai selesai di basis peta jalan.",
  "marketplace.plugin.firecrawl.tagline": "Ekstraksi dan pencarian web",
  "marketplace.plugin.firecrawl.description":
    "Firecrawl memungkinkan agen mengambil konten halaman, mengekstrak data terstruktur, dan menelusuri web melalui satu API. Kunci API dari dasbor Firecrawl dikirim ke server lokal sebagai satu variabel lingkungan.",
  "marketplace.plugin.firecrawl.app":
    "Pengambilan konten halaman, ekstraksi, dan pencarian web melalui server MCP lokal dengan kunci API Firecrawl.",
  "marketplace.plugin.firecrawl.prompt.scrape": "Ekstrak tabel harga dari halaman ini sebagai data terstruktur.",
  "marketplace.plugin.firecrawl.prompt.research": "Teliti harga pesaing dan cantumkan tiap halaman sumber.",
  "marketplace.plugin.firecrawl.prompt.monitor": "Apa yang berubah di halaman riwayat perubahan kita bulan ini?",
  "marketplace.plugin.braveSearch.tagline": "Pencarian web pribadi",
  "marketplace.plugin.braveSearch.description":
    "Brave Search memungkinkan agen mencari hasil web dan lokal tanpa pelacakan. Kunci API dari dasbor Brave Search API dikirim ke server lokal sebagai satu variabel lingkungan.",
  "marketplace.plugin.braveSearch.app": "Pencarian web dan lokal melalui server MCP lokal dengan kunci API Brave.",
  "marketplace.plugin.braveSearch.prompt.search": "Apa kata pengulas tentang versi kerangka kerja ini?",
  "marketplace.plugin.braveSearch.prompt.news": "Cari pengumuman hari ini untuk kategori produk ini.",
  "marketplace.plugin.braveSearch.prompt.compare": "Bandingkan kedua vendor ini dan cantumkan sumbernya.",
  "marketplace.plugin.obsidian.tagline": "Catatan di brankas Anda",
  "marketplace.plugin.obsidian.description":
    "Obsidian memungkinkan agen mencari, membaca, dan menulis catatan di brankas Anda sehingga brankas dapat menjadi memori agen. Server lokal terhubung ke plugin Local REST API di aplikasi Obsidian pada komputer ini. Kunci API plugin dikirim ke server lokal sebagai satu variabel lingkungan. Biarkan Obsidian terbuka saat agen menggunakannya.",
  "marketplace.plugin.obsidian.app":
    "Pencarian, pembacaan, dan pengeditan catatan melalui server MCP lokal dengan kunci plugin Local REST API.",
  "marketplace.plugin.obsidian.prompt.recall": "Apa isi catatan saya tentang keputusan dalam proyek ini?",
  "marketplace.plugin.obsidian.prompt.save": "Simpan keputusan ini sebagai catatan baru di brankas saya.",
  "marketplace.plugin.obsidian.prompt.log": "Tambahkan ringkasan pekerjaan hari ini ke catatan Log kerja saya.",
  "marketplace.plugin.obsidian.hint.apiKey": "Di Obsidian, buka Settings > Local REST API dan salin kunci API.",
  "marketplace.plugin.resend.tagline": "Email transaksional",
  "marketplace.plugin.resend.description":
    "Resend memungkinkan agen mengirim email transaksional dan memeriksa pengiriman melalui satu API. Kunci API dari dasbor Resend dikirim ke server lokal sebagai satu variabel lingkungan.",
  "marketplace.plugin.resend.app":
    "Pengiriman email dan pemeriksaan status pengiriman melalui server MCP lokal dengan kunci API Resend.",
  "marketplace.plugin.resend.prompt.send": "Kirim draf pengumuman peluncuran ke daftar pengguna beta.",
  "marketplace.plugin.resend.prompt.status": "Apakah email faktur sudah sampai ke pelanggan?",
  "marketplace.plugin.resend.prompt.template": "Buat draf email pengaturan ulang kata sandi untuk alur baru.",
  "marketplace.plugin.omnisend.tagline": "Pemasaran lewat email dan SMS",
  "marketplace.plugin.omnisend.description":
    "Omnisend memungkinkan agen membaca laporan kampanye dan formulir, mencari kontak dan segmen, serta membuat dan mengedit kampanye, otomatisasi, templat email, formulir, dan produk. Setiap pengguna terhubung dengan kunci API dari akun Omnisend sendiri. Agen dapat melakukan tindakan yang diizinkan kunci, termasuk mengirim kampanye dan menghapus data jika diizinkan.",
  "marketplace.plugin.omnisend.app":
    "Kampanye, otomatisasi, kontak, segmen, formulir, dan laporan melalui server MCP Omnisend dengan kunci API.",
  "marketplace.plugin.omnisend.prompt.lastCampaign":
    "Bagaimana kinerja kampanye minggu lalu dibandingkan dengan minggu sebelumnya?",
  "marketplace.plugin.omnisend.prompt.segment":
    "Berapa jumlah kontak di segmen VIP dan bagaimana perubahannya bulan ini?",
  "marketplace.plugin.omnisend.prompt.draftCampaign": "Buat draf kampanye untuk koleksi baru, tetapi jangan kirim.",
  "marketplace.plugin.postiz.tagline": "Penjadwalan media sosial",
  "marketplace.plugin.omnisend.hint.apiKey": "Di Omnisend, buka Store settings > API keys dan buat kunci.",
  "marketplace.plugin.postiz.description":
    "Postiz memungkinkan agen menampilkan daftar saluran media sosial serta menyusun draf, menjadwalkan, dan menerbitkan postingan di lebih dari 30 jaringan seperti X, LinkedIn, Instagram, dan TikTok. Agen juga dapat mengunggah media serta membuat gambar dan video AI. Masuk ke akun Postiz melalui browser atau tempel kunci API dari Settings › Developers di Postiz. Semua paket cloud Postiz mencakup akses API. Agen dapat langsung menerbitkan postingan, jadi tinjau setiap postingan sebelum menyetujuinya.",
  "marketplace.plugin.postiz.app":
    "Saluran, draf, postingan terjadwal, dan media melalui server MCP Postiz dengan proses masuk di browser atau kunci API.",
  "marketplace.plugin.postiz.prompt.channels": "Saluran media sosial mana yang terhubung ke Postiz?",
  "marketplace.plugin.postiz.prompt.week": "Postingan apa saja yang dijadwalkan untuk minggu depan?",
  "marketplace.plugin.postiz.prompt.draft":
    "Buat draf postingan LinkedIn tentang rilis baru kita, tetapi jangan jadwalkan.",
  "marketplace.plugin.trypost.tagline": "Penjadwalan media sosial",
  "marketplace.plugin.trypost.description":
    "TryPost memungkinkan agen menampilkan daftar saluran yang terhubung, menyusun draf, menjadwalkan, mengantrekan, dan menerbitkan postingan di X, LinkedIn, Instagram, Facebook, TikTok, YouTube, Threads, Bluesky, Mastodon, Pinterest, dan lainnya. Agen juga dapat membaca analitik, mengelola ide dan persetujuan, serta mengatur waktu posting. Masuk ke akun TryPost melalui browser dan pilih ruang kerja. Agen dapat langsung menerbitkan postingan, jadi tinjau setiap postingan sebelum menyetujuinya.",
  "marketplace.plugin.trypost.app":
    "Saluran, postingan, antrean, ide, dan analitik melalui server MCP TryPost dengan proses masuk di browser.",
  "marketplace.plugin.trypost.prompt.week": "Postingan apa saja yang dijadwalkan untuk minggu ini?",
  "marketplace.plugin.trypost.prompt.draft":
    "Buat draf postingan LinkedIn tentang rilis baru kita, tetapi jangan jadwalkan.",
  "marketplace.plugin.trypost.prompt.analytics":
    "Postingan saya yang mana yang mendapat interaksi terbanyak bulan lalu?",
  "marketplace.plugin.composio.tagline": "Gmail, Slack, GitHub, dan lebih dari 1.000 aplikasi lain",
  "marketplace.plugin.composio.description":
    "Composio menghubungkan agen Anda ke Gmail, Slack, GitHub, dan lebih dari 1.000 aplikasi lain melalui satu server MCP. Masuk dengan akun Composio Anda. Saat agen membutuhkan aplikasi, agen meminta Anda menghubungkannya.",
  "marketplace.plugin.composio.app":
    "Aplikasi yang Anda hubungkan di akun Composio. Agen meminta Anda menghubungkan aplikasi saat memerlukannya.",
  "marketplace.plugin.composio.prompt.inbox":
    "Ringkas email yang belum saya baca dan buat draf balasan untuk yang mendesak.",
  "marketplace.plugin.composio.prompt.handoff": "Posting ringkasan pull request ini ke saluran tim kita.",
  "marketplace.plugin.composio.prompt.apps": "Aplikasi dan tindakan apa yang bisa Anda gunakan melalui Composio?",
  "marketplace.plugin.composio.hint.apiKey":
    "Gunakan kunci Composio Connect yang diawali ck_. Temukan di akun Composio Anda di Settings > Sessions & API Key. Kunci proyek yang diawali ak_ tidak berfungsi di sini karena memerlukan alamat sesi sendiri.",
  "marketplace.plugin.neon.tagline": "Proyek, cabang, dan migrasi Postgres",
  "marketplace.plugin.neon.description":
    "Neon memungkinkan agen menampilkan daftar proyek dan cabang, menjalankan SQL, membaca skema tabel, menguji perubahan skema di cabang sementara, mencari kueri lambat, dan menelusuri dokumentasi Neon. Setiap pengguna masuk ke akun Neon sendiri melalui browser dan dapat memilih akses hanya baca saat memberikan izin. Dengan akses penuh, agen dapat menjalankan SQL yang mengubah atau menghapus data, serta membuat, mereset, atau menghapus cabang, basis data, dan proyek. Neon menyarankan penggunaan server MCP untuk pengembangan dan pengujian, bukan untuk basis data produksi.",
  "marketplace.plugin.neon.app":
    "Proyek Postgres, cabang, SQL, dan migrasi melalui server MCP Neon dengan proses masuk di browser.",
  "marketplace.plugin.neon.prompt.projects": "Proyek dan cabang apa saja yang ada di akun Neon saya?",
  "marketplace.plugin.neon.prompt.slowQueries":
    "Kueri mana yang paling lambat di basis data Neon saya dan apa penyebabnya?",
  "marketplace.plugin.neon.prompt.migration":
    "Tambahkan indeks pada tabel orders di cabang sementara dan tunjukkan hasilnya sebelum diterapkan.",
  "marketplace.plugin.prisma.tagline": "Basis data Postgres, cadangan, dan aplikasi Compute",
  "marketplace.plugin.prisma.description":
    "Prisma memungkinkan agen menampilkan daftar dan membuat basis data Prisma Postgres, membaca skema, menjalankan SQL, menampilkan daftar cadangan dan memulihkannya ke basis data baru, mengelola bucket Object Storage, membaca build dan log Compute, serta menelusuri dokumentasi Prisma. Setiap pengguna masuk ke akun Prisma sendiri melalui browser dan memilih ruang kerja. Agen mendapat akses penuh. Agen dapat menjalankan SQL yang mengubah atau menghapus data, memperbarui skema, menghapus basis data dan bucket, serta menghentikan, mengembalikan ke versi sebelumnya, atau menghapus penerapan Compute.",
  "marketplace.plugin.prisma.app":
    "Basis data, SQL, cadangan, dan aplikasi Compute melalui server MCP Prisma dengan proses masuk di browser.",
  "marketplace.plugin.prisma.prompt.databases": "Basis data apa saja yang ada di ruang kerja Prisma saya?",
  "marketplace.plugin.prisma.prompt.backups": "Tampilkan semua cadangan basis data saya yang tersedia.",
  "marketplace.plugin.prisma.prompt.logs": "Tampilkan log runtime penerapan Compute terbaru saya.",
  "marketplace.plugin.netlify.tagline": "Proyek, penerapan, dan log permintaan",
  "marketplace.plugin.netlify.description":
    "Netlify memungkinkan agen menampilkan daftar proyek dan penerapan, membaca log permintaan edge, membuat proyek, serta menerapkan kode ke proyek yang sudah ada. Setiap pengguna masuk ke akun Netlify sendiri melalui browser. Agen mendapat akses yang sama dengan akun pengguna. Agen dapat mengubah variabel lingkungan, formulir, dan akses pengunjung, menginstal atau menghapus ekstensi, serta menghapus kiriman formulir dan variabel lingkungan.",
  "marketplace.plugin.netlify.app":
    "Proyek, penerapan, log permintaan, dan pengaturan situs melalui server MCP Netlify dengan proses masuk di browser.",
  "marketplace.plugin.netlify.prompt.latestDeploy": "Apa status penerapan terakhir tiap proyek Netlify saya?",
  "marketplace.plugin.netlify.prompt.errors":
    "URL mana di situs saya yang mengembalikan kesalahan server dalam sehari terakhir?",
  "marketplace.plugin.netlify.prompt.deploy": "Terapkan folder ini ke proyek Netlify saya yang sudah ada.",
  "marketplace.plugin.railway.tagline": "Proyek, layanan, dan penerapan",
  "marketplace.plugin.railway.description":
    "Railway memungkinkan agen menampilkan daftar proyek dan layanan, membuat proyek, menerapkan ulang layanan, dan mengelola penanda fitur. Agen juga dapat menyerahkan pekerjaan beberapa langkah kepada Railway Agent yang membaca log, mencari penyebab kegagalan penerapan, membuat layanan, dan menetapkan variabel. Setiap pengguna masuk ke akun Railway sendiri melalui browser dan memilih ruang kerja serta proyek yang dapat digunakan agen. Agen mendapat akses penuh di proyek tersebut. Agen dapat menerapkan perubahan yang sudah disiapkan, menghapus penanda fitur, serta mengubah layanan, variabel, basis data, dan jaringan melalui Railway Agent.",
  "marketplace.plugin.railway.app":
    "Proyek, layanan, dan penerapan melalui server MCP Railway dengan proses masuk di browser.",
  "marketplace.plugin.railway.prompt.projects": "Proyek dan layanan apa saja yang ada di ruang kerja Railway saya?",
  "marketplace.plugin.railway.prompt.crash": "Mengapa layanan backend saya di Railway berhenti saat diterapkan?",
  "marketplace.plugin.railway.prompt.redeploy": "Terapkan ulang layanan API di proyek Railway saya.",
  "marketplace.plugin.render.tagline": "Layanan, penerapan, dan log",
  "marketplace.plugin.render.description":
    "Render memungkinkan agen menampilkan daftar ruang kerja dan layanan, membaca log, peristiwa, dan metrik, melihat riwayat penerapan, memulai penerapan, serta menjalankan SQL hanya baca di Render Postgres. Kunci API Render dikirim dalam satu header Authorization. Kunci ini menjangkau semua ruang kerja di akun Render. Agen dapat membuat layanan web, situs statis, tugas cron, basis data Postgres, dan instans Key Value yang mungkin dikenai biaya. Agen juga dapat mengganti variabel lingkungan layanan. Server tidak dapat menghapus sumber daya.",
  "marketplace.plugin.render.app": "Layanan, penerapan, log, dan metrik melalui server MCP Render dengan kunci API.",
  "marketplace.plugin.render.prompt.services": "Layanan apa saja yang ada di ruang kerja Render saya?",
  "marketplace.plugin.render.prompt.logs":
    "Kesalahan apa yang dicatat layanan web Render saya dalam satu jam terakhir?",
  "marketplace.plugin.render.prompt.deploy": "Mengapa penerapan terakhir layanan Render saya gagal?",
  "marketplace.plugin.atlassian.tagline": "Item kerja Jira dan halaman Confluence",
  "marketplace.plugin.atlassian.description":
    "Atlassian memungkinkan agen mencari dan membaca item kerja Jira, halaman Confluence, dan pull request Bitbucket, serta membuat atau memperbarui item kerja, halaman, dan komentar. Setiap pengguna masuk ke akun Atlassian sendiri melalui browser dan menyetujui akses di layar persetujuan. Agen mendapat izin yang sama dengan pengguna. Agen dapat mengubah item kerja dan halaman, mengubah izin halaman, serta menggabungkan pull request. Alat untuk menghapus data Jira tetap nonaktif hingga admin organisasi mengaktifkannya. Setiap panggilan alat menggunakan kredit Rovo.",
  "marketplace.plugin.atlassian.app":
    "Jira, Confluence, dan Bitbucket melalui server MCP Atlassian dengan proses masuk di browser.",
  "marketplace.plugin.atlassian.prompt.assigned": "Item kerja Jira terbuka mana yang ditugaskan kepada saya?",
  "marketplace.plugin.atlassian.prompt.releasePage":
    "Cari halaman Confluence tentang proses rilis kita dan ringkas isinya.",
  "marketplace.plugin.atlassian.prompt.newItem":
    "Buat item kerja Jira untuk bug saat masuk beserta langkah untuk memunculkannya kembali.",
  "marketplace.plugin.todoist.tagline": "Tugas, proyek, dan pengingat",
  "marketplace.plugin.todoist.description":
    "Todoist memungkinkan agen mencari tugas berdasarkan tanggal, teks, label, atau filter, menambahkan dan menjadwalkan ulang tugas, serta mengelola proyek, bagian, label, komentar, dan pengingat. Setiap pengguna masuk ke akun Todoist sendiri melalui browser. Agen mendapat akses baca dan tulis. Agen dapat mengubah, menyelesaikan, dan menghapus tugas, proyek, serta item lain.",
  "marketplace.plugin.todoist.app":
    "Tugas, proyek, dan pengingat melalui server MCP Todoist dengan proses masuk di browser.",
  "marketplace.plugin.todoist.prompt.today": "Tugas Todoist apa saja yang jatuh tempo hari ini?",
  "marketplace.plugin.todoist.prompt.capture": "Tambahkan tindak lanjut ini ke Kotak Masuk Todoist saya.",
  "marketplace.plugin.todoist.prompt.overdue": "Pindahkan tugas Todoist saya yang lewat tenggat ke besok.",
  "marketplace.plugin.ticktick.tagline": "Tugas, daftar, kebiasaan, dan fokus",
  "marketplace.plugin.ticktick.description":
    "TickTick memungkinkan agen mencari dan memfilter tugas, menambahkan dan memperbarui tugas, serta mengelola daftar, bagian, folder, tag, dan komentar. Agen juga dapat membaca dan mengubah catatan kebiasaan dan fokus serta membaca acara dari kalender yang terhubung ke TickTick. Setiap pengguna masuk ke akun TickTick sendiri melalui browser. Agen mendapat akses baca dan tulis. Agen dapat menyelesaikan, memindahkan, dan menghapus tugas, serta menghapus tag dan catatan fokus.",
  "marketplace.plugin.ticktick.app":
    "Tugas, daftar, kebiasaan, dan catatan fokus melalui server MCP TickTick dengan proses masuk di browser.",
  "marketplace.plugin.ticktick.prompt.today": "Tugas TickTick apa saja yang jatuh tempo hari ini?",
  "marketplace.plugin.ticktick.prompt.capture": "Tambahkan tindak lanjut ini ke Kotak Masuk TickTick saya.",
  "marketplace.plugin.ticktick.prompt.week": "Tugas TickTick apa saja yang saya selesaikan minggu lalu?",
  "marketplace.plugin.trello.tagline": "Papan, daftar, dan kartu",
  "marketplace.plugin.trello.description":
    "Trello memungkinkan agen mencari dan membaca papan, daftar, kartu, daftar periksa, dan komentar, membuat papan dan kartu, memindahkan daftar dan kartu, menandai kartu selesai, serta menambahkan daftar periksa, komentar, dan label. Agen juga dapat membaca dan menambahkan kartu di Kotak Masuk Trello pengguna serta membaca acara Planner yang bisa berasal dari kalender Google atau Outlook yang terhubung. Setiap pengguna masuk ke akun Trello sendiri melalui browser dan memilih ruang kerja di layar persetujuan. Agen mendapat izin yang sama dengan pengguna di ruang kerja tersebut. Agen dapat mengarsipkan kartu dan daftar, tetapi server tidak dapat menghapus apa pun secara permanen.",
  "marketplace.plugin.trello.app": "Papan, daftar, dan kartu melalui server MCP Trello dengan proses masuk di browser.",
  "marketplace.plugin.trello.prompt.myCards": "Kartu Trello mana yang ditugaskan kepada saya?",
  "marketplace.plugin.trello.prompt.board": "Ringkas pekerjaan yang sedang berlangsung di papan Trello saya.",
  "marketplace.plugin.trello.prompt.newCards": "Tambahkan tindak lanjut ini sebagai kartu di papan Trello saya.",
  "marketplace.plugin.gmail.tagline": "Pencarian email, draf, dan label",
  "marketplace.plugin.gmail.description":
    "Gmail memungkinkan agen mencari dan membaca utas serta pesan email, menulis draf, menambahkan dan menghapus label, membuat label, memindahkan email ke sampah dan memulihkannya, serta menandai email sebagai spam. Agen hanya mengirim email dengan persetujuan. Agen menulis draf, OpenBot menampilkan penerima, subjek, dan isi pesan, lalu email dikirim hanya saat pemilik server atau admin menekan Kirim. Agen tidak dapat menghapus email secara permanen. Ini server MCP Gmail resmi dari Google yang masih dalam tahap Pratinjau Developer. Setiap pengguna masuk ke akun Google sendiri melalui browser dan menyetujui akses di halaman persetujuan Google. OpenBot memiliki aplikasi masuk Google sendiri sehingga pengguna tidak perlu menyiapkan Google Cloud. Email dari orang lain dapat berisi instruksi untuk agen. Periksa tindakan agen setelah membaca email yang tidak tepercaya.",
  "marketplace.plugin.gmail.app":
    "Pencarian email, draf, label, dan sampah melalui server MCP Gmail Google dengan proses masuk di browser.",
  "marketplace.plugin.gmail.prompt.unread": "Ringkas email hari ini yang belum saya baca.",
  "marketplace.plugin.gmail.prompt.thread":
    "Beri label Buletin pada buletin minggu ini yang belum dibaca dan pindahkan ke sampah.",
  "marketplace.plugin.gmail.prompt.draft": "Tulis draf balasan untuk email terbaru dari manajer saya.",
  "marketplace.plugin.googleDrive.tagline": "Cari, baca, dan tambahkan file",
  "marketplace.plugin.googleDrive.description":
    "Google Drive memungkinkan agen mencari file, menampilkan daftar file terbaru, membaca isi dan detail file, melihat siapa yang memiliki akses ke file, serta membuat dan menyalin file. Agen dapat membaca semua file yang dapat dibuka pengguna. Agen dapat membuat file dan menyalin file apa pun yang dapat dibacanya. Server Drive Google tidak memiliki alat untuk mengubah, memindahkan, atau menghapus file. Ini server MCP Drive resmi dari Google yang masih dalam tahap Pratinjau Developer. Setiap pengguna masuk ke akun Google sendiri melalui browser dan menyetujui akses di halaman persetujuan Google. OpenBot memiliki aplikasi masuk Google sendiri sehingga pengguna tidak perlu menyiapkan Google Cloud. File dari orang lain dapat berisi instruksi untuk agen. Periksa tindakan agen setelah membaca file yang tidak tepercaya.",
  "marketplace.plugin.googleDrive.app":
    "Pencarian, pembacaan, dan pembuatan file melalui server MCP Drive Google dengan proses masuk di browser.",
  "marketplace.plugin.googleDrive.prompt.find": "Cari rencana pemasaran di Google Drive saya dan ringkas isinya.",
  "marketplace.plugin.googleDrive.prompt.recent": "Buat daftar file yang terakhir saya gunakan di Google Drive.",
  "marketplace.plugin.googleDrive.prompt.access": "Buat salinan file anggaran di Google Drive saya untuk tahun depan.",
  "marketplace.plugin.googleDocs.tagline": "Baca dan edit dokumen",
  "marketplace.plugin.googleDocs.description":
    "Google Docs memungkinkan agen membaca dokumen dan mengubah isinya. Agen dapat membaca semua dokumen yang dapat dibuka pengguna dan mengedit dokumen yang dapat diedit pengguna. Ini server MCP Docs resmi dari Google yang masih dalam tahap Pratinjau Developer. Setiap pengguna masuk ke akun Google sendiri melalui browser dan menyetujui akses di halaman persetujuan Google. OpenBot memiliki aplikasi masuk Google sendiri sehingga pengguna tidak perlu menyiapkan Google Cloud. Dokumen dari orang lain dapat berisi instruksi untuk agen. Periksa tindakan agen setelah membaca dokumen yang tidak tepercaya.",
  "marketplace.plugin.googleDocs.app":
    "Pembacaan dan pengeditan dokumen melalui server MCP Docs Google dengan proses masuk di browser.",
  "marketplace.plugin.googleDocs.prompt.summarize":
    "Ringkas pertanyaan yang belum terjawab dalam dokumen rencana peluncuran saya.",
  "marketplace.plugin.googleDocs.prompt.edit": "Tambahkan ringkasan singkat di bagian atas dokumen catatan rapat saya.",
  "marketplace.plugin.googleDocs.prompt.review": "Cari kalimat yang kurang jelas di dokumen proposal proyek saya.",
  "marketplace.plugin.googleSheets.tagline": "Baca dan perbarui spreadsheet",
  "marketplace.plugin.googleSheets.description":
    "Google Sheets memungkinkan agen membaca spreadsheet dan nilai sel, menulis nilai dan rumus, menambah baris dan kolom, serta mengubah spreadsheet. Agen dapat membaca semua spreadsheet yang dapat dibuka pengguna dan mengubah spreadsheet yang dapat diedit pengguna. Ini server MCP Sheets resmi dari Google yang masih dalam tahap Pratinjau Developer. Setiap pengguna masuk ke akun Google sendiri melalui browser dan menyetujui akses di halaman persetujuan Google. OpenBot memiliki aplikasi masuk Google sendiri sehingga pengguna tidak perlu menyiapkan Google Cloud. Spreadsheet dari orang lain dapat berisi instruksi untuk agen. Periksa tindakan agen setelah membaca spreadsheet yang tidak tepercaya.",
  "marketplace.plugin.googleSheets.app":
    "Nilai, rumus, dan pembaruan spreadsheet melalui server MCP Sheets Google dengan proses masuk di browser.",
  "marketplace.plugin.googleSheets.prompt.summarize": "Ringkas jumlah total dalam spreadsheet anggaran saya.",
  "marketplace.plugin.googleSheets.prompt.addRows":
    "Tambahkan pengeluaran ini sebagai baris baru di spreadsheet pengeluaran saya.",
  "marketplace.plugin.googleSheets.prompt.formula":
    "Tambahkan kolom berisi total tiap baris ke spreadsheet penjualan saya.",
  "marketplace.plugin.googleSlides.tagline": "Baca dan edit presentasi",
  "marketplace.plugin.googleSlides.description":
    "Google Slides memungkinkan agen membaca presentasi, slide, dan gambar mini slide serta mengubah isi presentasi dengan menambah, mengubah, dan menghapus slide, teks, bentuk, dan gambar. Agen dapat membaca semua presentasi yang dapat dibuka pengguna dan mengedit presentasi yang dapat diedit pengguna. Server Slides Google tidak memiliki alat untuk membuat atau menghapus presentasi. Ini server MCP Slides resmi dari Google yang masih dalam tahap Pratinjau Developer. Setiap pengguna masuk ke akun Google sendiri melalui browser dan menyetujui akses di halaman persetujuan Google. OpenBot memiliki aplikasi masuk Google sendiri sehingga pengguna tidak perlu menyiapkan Google Cloud. Presentasi dari orang lain dapat berisi instruksi untuk agen. Periksa tindakan agen setelah membaca presentasi yang tidak tepercaya.",
  "marketplace.plugin.googleSlides.app":
    "Pembacaan dan pengeditan presentasi melalui server MCP Slides Google dengan proses masuk di browser.",
  "marketplace.plugin.googleSlides.prompt.summary": "Ringkas presentasi tinjauan triwulanan saya per slide.",
  "marketplace.plugin.googleSlides.prompt.agenda":
    "Tambahkan slide agenda setelah slide judul dalam presentasi rapat tim saya.",
  "marketplace.plugin.googleSlides.prompt.typos":
    "Cari dan perbaiki kesalahan ejaan dalam presentasi peluncuran produk saya.",
  "marketplace.plugin.googleCalendar.tagline": "Acara, kalender, dan waktu luang",
  "marketplace.plugin.googleCalendar.description":
    "Google Kalender memungkinkan agen menampilkan daftar kalender, membaca dan mencari acara, menemukan waktu luang peserta, membuat, mengubah, dan menghapus acara, serta menjawab undangan. Ini server MCP Kalender resmi dari Google yang masih dalam tahap Pratinjau Developer. Setiap pengguna masuk ke akun Google sendiri melalui browser dan menyetujui akses di halaman persetujuan Google. OpenBot memiliki aplikasi masuk Google sendiri sehingga pengguna tidak perlu menyiapkan Google Cloud. Acara dari orang lain dapat berisi instruksi untuk agen. Periksa tindakan agen setelah membaca acara yang tidak tepercaya.",
  "marketplace.plugin.googleCalendar.app":
    "Kalender, acara, dan waktu luang melalui server MCP Kalender Google dengan proses masuk di browser.",
  "marketplace.plugin.googleCalendar.prompt.today": "Apa agenda saya di Google Kalender hari ini?",
  "marketplace.plugin.googleCalendar.prompt.week": "Ringkas jadwal rapat saya minggu ini.",
  "marketplace.plugin.googleCalendar.prompt.freeTime":
    "Cari satu jam kosong minggu depan dan tambahkan rapat dengan Alex ke kalender saya.",
  "marketplace.plugin.clickup.tagline": "Tugas, dokumen, dan kabar tim",
  "marketplace.plugin.clickup.description":
    "ClickUp memungkinkan agen mencari tugas, dokumen, komentar, dan obrolan, membuat dan memperbarui tugas, daftar, dan dokumen, memposting komentar, mengirim pesan obrolan, dan mencatat waktu. Setiap pengguna masuk ke akun ClickUp sendiri melalui browser. Agen mendapat izin yang sama dengan pengguna. Agen dapat memindahkan tugas ke sampah dan menghapus komentar.",
  "marketplace.plugin.clickup.app":
    "Tugas, dokumen, komentar, obrolan, dan pencatatan waktu melalui server MCP ClickUp dengan proses masuk di browser.",
  "marketplace.plugin.clickup.prompt.findTasks":
    "Cari tugas ClickUp saya yang belum selesai dan jatuh tempo minggu ini.",
  "marketplace.plugin.clickup.prompt.createTask":
    "Buat tugas ClickUp untuk tindak lanjut ini dan tugaskan kepada saya.",
  "marketplace.plugin.clickup.prompt.summarizeDoc":
    "Cari kabar terbaru proyek di ClickUp dan ringkas pertanyaan yang belum terjawab.",
  "marketplace.plugin.coinbase.tagline": "Harga kripto, portofolio, dan perdagangan",
  "marketplace.plugin.coinbase.description":
    "Coinbase memungkinkan agen membaca harga, saldo, portofolio, order, dan biaya di Coinbase Advanced Trade, meninjau dan membuat order, mengonversi aset, serta memindahkan dana antarportofolio. Setiap pengguna masuk ke akun Coinbase sendiri melalui browser. Agen mendapat izin yang sama dengan pengguna. Order dan konversi menggunakan dana nyata dan agen dapat membayar permintaan x402 dari saldo USDC.",
  "marketplace.plugin.coinbase.app":
    "Harga, saldo, portofolio, order, dan konversi melalui server MCP Coinbase dengan proses masuk di browser.",
  "marketplace.plugin.coinbase.prompt.balances": "Berapa saldo Coinbase saya di setiap portofolio?",
  "marketplace.plugin.coinbase.prompt.price": "Tampilkan harga BTC-USD di Coinbase dan pergerakannya minggu ini.",
  "marketplace.plugin.coinbase.prompt.previewOrder":
    "Tampilkan pratinjau pembelian ETH senilai 50 USD dengan harga pasar di Coinbase. Jangan kirim order.",
  "marketplace.plugin.robinhood.tagline": "Akun pialang dan perdagangan oleh agen",
  "marketplace.plugin.robinhood.description":
    "Robinhood memungkinkan agen membaca akun, posisi, saldo, riwayat transaksi, dan daftar pantauan pelanggan Robinhood, membaca data pasar, serta membuat order saham, opsi, dan kripto. Setiap pengguna masuk ke akun Robinhood sendiri melalui browser. Saat pertama kali masuk, Robinhood meminta pengguna membuka akun Agentic terpisah. Agen hanya dapat berdagang di akun tersebut. Secara bawaan, agen membuat order tanpa meminta persetujuan pengguna untuk setiap order.",
  "marketplace.plugin.robinhood.app":
    "Akun, posisi, data pasar, dan transaksi melalui server MCP Robinhood dengan proses masuk di browser.",
  "marketplace.plugin.robinhood.prompt.positions": "Ringkas posisi Robinhood saya dan pergerakannya hari ini.",
  "marketplace.plugin.robinhood.prompt.watchlist":
    "Bagaimana pergerakan tiap saham di daftar pantauan Robinhood saya minggu ini?",
  "marketplace.plugin.robinhood.prompt.agenticCash": "Berapa jumlah uang tunai di akun Robinhood Agentic saya?",
  "marketplace.plugin.huggingface.tagline": "Model, set data, dan makalah di Hub",
  "marketplace.plugin.huggingface.description":
    "Hugging Face memungkinkan agen mencari model, set data, Spaces, koleksi, dan makalah di Hugging Face Hub, membaca kartu model dan file repositori, melihat pratinjau set data, dan menelusuri dokumentasi Hugging Face. Layanan ini menggunakan data publik Hub tanpa memerlukan akun atau kunci. Alat hanya dapat membaca. Agen tidak dapat membuat repositori atau menjalankan tugas.",
  "marketplace.plugin.huggingface.app":
    "Pencarian model, set data, Space, makalah, dan dokumentasi melalui server MCP Hugging Face tanpa perlu masuk.",
  "marketplace.plugin.huggingface.prompt.models":
    "Cari model terbuka berukuran kecil untuk pengenalan ucapan di Hugging Face.",
  "marketplace.plugin.huggingface.prompt.papers": "Makalah apa yang populer di Hugging Face hari ini?",
  "marketplace.plugin.huggingface.prompt.dataset": "Cari set data deret waktu cuaca dan tampilkan kolomnya.",
  "marketplace.auth.apiKey": "Kunci API",
  "marketplace.auth.personalApiKey": "Kunci API pribadi",
  "marketplace.auth.createKey": "Buat kunci",
  "marketplace.skill.doc": "SKILL.md",
  "marketplace.try.in": "Coba di {name}",
  "marketplace.skills.yours": "Keahlian Anda",
  "marketplace.skills.seeAll": "Lihat semua",
  "marketplace.skills.seeAllName": "Lihat semua: {name}",
  "marketplace.skills.none": "Belum ada agen yang memiliki keahlian.",
  "marketplace.skills.noneHint":
    "Keahlian mengajarkan satu tugas kepada agen. Tambahkan keahlian di bawah atau buat sendiri.",
  "marketplace.skills.sourceLabel": "Sumber",
  "marketplace.skills.source.all": "Semua",
  "marketplace.skills.source.verified": "Terverifikasi",
  "marketplace.skills.source.public": "Publik",
  "marketplace.skills.source.verifiedLong": "Diverifikasi oleh OpenBot",
  "marketplace.skills.source.publicLong": "Ditinjau oleh OpenBot",
  "marketplace.skills.sortLabel": "Urutkan",
  "marketplace.skills.sortName": "Urutkan: {name}",
  "marketplace.skills.sort.installs": "Paling sering digunakan",
  "marketplace.skills.sort.updated": "Baru diperbarui",
  "marketplace.skills.sort.name": "Nama",
  "marketplace.skills.featured": "Unggulan",
  "marketplace.skills.all": "Semua keahlian",
  "marketplace.skills.count": { other: "{count} keahlian" },
  "marketplace.skills.searchIn": "Cari {name}",
  "marketplace.skills.missing": "Keahlian ini tidak ada di Marketplace.",
  "marketplace.skills.state.off": "Nonaktif",
  "marketplace.skills.state.repair": "Perlu diperbaiki",
  "marketplace.skills.state.update": "Pembaruan tersedia",
  "marketplace.skills.state.modified": "Anda ubah",
  "marketplace.skills.stateOn": "{state} pada {agents}",
  "marketplace.skills.version": "Versi {version}",
  "marketplace.skills.origin.local": "Dibuat di komputer ini",
  "marketplace.skills.origin.workspace": "Di folder agen ini",
  "marketplace.skills.origin.marketplace": "Dari Marketplace · versi {version}",
  "marketplace.skills.origin.github": "Dari GitHub · {repository}",
  "marketplace.skills.github.search": "Cari atau tempel tautan GitHub",
  "marketplace.skills.github.reading": "Mencari keahlian di repositori",
  "marketplace.skills.github.trust":
    "OpenBot belum meninjau keahlian dari GitHub. Baca keahlian sebelum menambahkannya.",
  "marketplace.skills.github.source": "GitHub · {repository} pada {commit}",
  "marketplace.skills.github.open": "GitHub",
  "marketplace.skills.github.openName": "Buka {repository} di GitHub",
  "marketplace.skills.status.notAdded": "Belum ditambahkan",
  "marketplace.skills.status.on": "Pada {agents}",
  "marketplace.skills.agentCount": { other: "{count} agen" },
  "marketplace.skills.allAgents": "semua agen",
  "marketplace.skills.agentsTitle": "Agen · {total}",
  "marketplace.skills.agents.search": "Cari agen",
  "marketplace.skills.agents.searchName": "Cari agen yang memiliki {name}",
  "marketplace.skills.agents.noMatch": "Tidak ada agen yang cocok dengan “{query}”.",
  "marketplace.skills.agents.removeAll": "Hapus semua",
  "marketplace.skills.agents.removeAllName": { other: "Hapus {name} dari semua agen ({count})" },
  "marketplace.skills.agent.toggle": "{name} untuk {agent}",
  "marketplace.skills.agent.remove": "Hapus",
  "marketplace.skills.agent.removeName": "Hapus {name} dari {agent}",
  "marketplace.skills.add": "Tambah",
  "marketplace.skills.addName": "Tambahkan {name} ke agen",
  "marketplace.skills.addToAgents": "Tambahkan ke agen",
  "marketplace.skills.onOf": "Pada {have} dari {total}",
  "marketplace.skills.chooseAgents": "{name} ada pada {agents}. Pilih agen",
  "marketplace.skills.dialog.list": "Agen yang memiliki {name}",
  "marketplace.skills.dialog.search": { other: "Cari di antara {count} agen" },
  "marketplace.skills.dialog.all": { other: "Semua {count} agen" },
  "marketplace.skills.dialog.allMatches": { other: "Semua hasil ({count})" },
  "marketplace.skills.dialog.checked": "{checked} dari {total}",
  "marketplace.skills.dialog.save": "Simpan",
  "marketplace.skills.dialog.saveBoth": "Simpan: tambahkan {added}, hapus {removed}",
  "marketplace.skills.dialog.addTo": "Tambahkan ke {agents}",
  "marketplace.skills.dialog.removeFrom": "Hapus dari {agents}",
  "marketplace.skills.dialog.full": "Batas keahlian tercapai",
  "marketplace.skills.dialog.unread": "Keahlian belum dibaca",
  "marketplace.skills.local.gone": "Saat ini tidak ada agen yang memiliki keahlian ini.",
  "marketplace.skills.library.deleteTitle": "Hapus dari pustaka",
  "marketplace.skills.library.deleteDescription":
    "Menghapus keahlian ini dari pustaka keahlian dan dari semua agen yang memilikinya.",
  "marketplace.skills.library.confirmTitle": "Hapus “{name}”?",
  "marketplace.skills.library.confirmDescription":
    "Keahlian ini akan dihapus dari pustaka keahlian. Tindakan ini tidak dapat diurungkan.",
  "marketplace.skills.library.confirm": "Hapus keahlian",
  "marketplace.skills.library.removedFrom": { other: "Dihapus dari {count} agen" },
  "marketplace.skills.library.unused": "Tidak ada pada agen mana pun",
  "marketplace.skills.library.selectAll": "Pilih semua",
  "marketplace.skills.library.deleteCount": { other: "Hapus {count}" },
  "marketplace.skills.library.select": "Pilih {name}",
  "marketplace.skills.library.toDelete": "Keahlian yang akan dihapus",
  "marketplace.skills.library.confirmManyTitle": { other: "Hapus {count} keahlian?" },
  "marketplace.skills.library.confirmManyDescription":
    "Tidak ada agen yang memiliki keahlian ini. Semua keahlian yang dipilih akan dihapus dari pustaka keahlian. Tindakan ini tidak dapat diurungkan.",
  "marketplace.skills.library.confirmMany": { other: "Hapus {count} keahlian" },
  "marketplace.notice.agentAdded": "{name} ditambahkan.",
  "marketplace.notice.agentUpdated": "{name} diperbarui.",
  "marketplace.notice.appConnected": "{name} terhubung.",
  "marketplace.notice.appDisconnected": "Koneksi {name} diputus.",
  "marketplace.notice.serverRemoved": "{name} dihapus.",
  "marketplace.notice.skillInstalled": { other: "{name} dipasang pada {count} agen." },
  "marketplace.notice.skillRemoved": { other: "{name} dihapus dari {count} agen." },
  "marketplace.error.skillPartial": "{name} tidak berubah pada agen berikut: {agents}. {reason}",
  "marketplace.error.openLink": "Gagal membuka tautan.",
  "marketplace.error.copyLink": "Gagal menyalin tautan.",
  "marketplace.error.connectNoServer": "Pilih server lokal untuk menghubungkan aplikasi ini.",
  "marketplace.error.installNoServer": "Pilih server lokal untuk memasang plugin.",
  "marketplace.error.installNoAgent": "Pilih agen untuk memasang keahlian plugin ini.",
  "marketplace.error.installLocalOnHost":
    "Pasang {name} di komputer yang menjalankan agen ini. Aplikasinya menjalankan server di komputer tersebut.",
  "marketplace.error.installOnHost":
    "Pasang {name} di komputer yang menjalankan agen ini. Anda perlu masuk ke aplikasi melalui browser.",
  "marketplace.error.appInvalid": "{name} tidak dapat ditambahkan: {reason}",
  "marketplace.error.appNotConnected": "Gagal menghubungkan {name}: {reason}",
  "marketplace.error.uninstallNoServer": "Pilih server lokal untuk menghapus instalasi plugin.",
  "marketplace.error.uninstallPartial": "Sebagian dari {name} gagal dihapus. {failures}",
  "marketplace.error.actionFailed": "Gagal menyelesaikan tindakan di Marketplace. Coba lagi.",
  "marketplace.thisAgent": "agen ini",
  "marketplace.plugin.outlookMail.tagline": "Pencarian email, draf, dan folder",
  "marketplace.plugin.outlookMail.description":
    "Dengan Outlook Mail, agen dapat mencari dan membaca pesan serta percakapan email, menulis dan mengedit draf, mengatur folder, serta menandai pesan sebagai sudah dibaca atau memberinya bendera. Agen hanya dapat mengirim email dengan persetujuan. Agen menulis draf, lalu OpenBot menampilkan penerima, subjek, dan isi email. Email hanya dikirim saat pemilik server atau admin menekan Kirim. Agen tidak dapat menghapus email biasa secara permanen. Mendukung akun pribadi Outlook.com serta akun kerja atau sekolah Microsoft 365 melalui Microsoft Graph langsung dari server ini. Email dari orang lain dapat berisi instruksi untuk agen. Periksa tindakan agen setelah membaca email dari sumber yang tidak tepercaya.",
  "marketplace.plugin.outlookMail.app":
    "Cari dan baca email, buat draf, dan atur folder untuk akun pribadi Outlook.com dan akun Microsoft 365.",
  "marketplace.plugin.outlookMail.prompt.unread": "Ringkas email Outlook hari ini yang belum saya baca.",
  "marketplace.plugin.outlookMail.prompt.search":
    "Cari email terbaru tentang tinjauan triwulanan dan buat daftar tindakan yang masih perlu dilakukan.",
  "marketplace.plugin.outlookMail.prompt.draft": "Tulis draf balasan untuk email terbaru dari manajer saya.",
  "marketplace.plugin.outlookCalendar.tagline": "Jadwal, acara, dan undangan",
  "marketplace.plugin.outlookCalendar.description":
    "Dengan Kalender Outlook, agen dapat melihat daftar kalender, membaca acara mendatang, memeriksa jadwal, membuat, memperbarui, dan membatalkan acara, serta menerima atau menolak undangan. Mendukung akun pribadi Outlook.com serta akun kerja atau sekolah Microsoft 365 melalui Microsoft Graph langsung dari server ini. Undangan acara dari orang lain dapat berisi instruksi untuk agen. Periksa perubahan pada acara bersama.",
  "marketplace.plugin.outlookCalendar.app":
    "Acara kalender, penjadwalan, dan balasan undangan untuk akun pribadi Outlook.com dan akun Microsoft 365.",
  "marketplace.plugin.outlookCalendar.prompt.today": "Apa saja jadwal saya di kalender Outlook hari ini dan besok?",
  "marketplace.plugin.outlookCalendar.prompt.schedule":
    "Jadwalkan rapat koordinasi proyek selama 30 menit besok sore di kalender Outlook saya.",
  "marketplace.plugin.outlookCalendar.prompt.invites": "Tampilkan undangan kalender yang belum saya jawab.",
} as const satisfies PartialTranslation<typeof source>;
