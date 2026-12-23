import type { PartialTranslation } from "../../../message";
import type { messages as source } from "../../en/error/crm";

export const messages = {
  "error.crm.serverTooOld": "Server ini tidak mendukung CRM. Perbarui OpenBot di komputer yang menjalankannya.",
  "error.crm.tooLargeToSend": "Halaman CRM ini terlalu besar untuk dikirim ke klien ini.",
  "error.crm.customerMissing": "Pelanggan ini sudah tidak ada.",
  "error.crm.planMissing": "Paket ini sudah tidak ada.",
  "error.crm.paymentMissing": "Pembayaran ini sudah tidak ada.",
  "error.crm.tagMissing": "Tag ini sudah tidak ada.",
  "error.crm.statusMissing": "Status ini sudah tidak ada.",
  "error.crm.proposalMissing": "Saran ini sudah tidak ada atau sudah diputuskan.",
  "error.crm.tagExists": "Tag dengan nama ini sudah ada.",
  "error.crm.statusExists": "Status dengan nama ini sudah ada.",
  "error.crm.builtinStatus": "Anda tidak dapat mengganti nama atau menghapus status bawaan.",
  "error.crm.tooManyStatuses": "Jumlah status CRM mencapai batas. Hapus satu status terlebih dahulu.",
  "error.crm.tooManyTags": "Jumlah tag CRM mencapai batas. Hapus satu tag terlebih dahulu.",
  "error.crm.tooManyPlans": "Jumlah paket pelanggan ini mencapai batas. Hapus satu paket terlebih dahulu.",
  "error.crm.paymentPaid": "Pembayaran ini sudah lunas. Tandai sebagai belum dibayar terlebih dahulu.",
  "error.crm.splitTotal": "Jumlah semua bagian harus sama dengan jumlah pembayaran.",
  "error.crm.planEndsBeforeStart": "Tanggal berakhir paket tidak boleh mendahului tanggal mulainya.",
  "error.crm.currencyInUse": "Anda tidak dapat mengubah mata uang pelanggan yang memiliki paket atau pembayaran.",
  "error.crm.badCursor": "Halaman ini sudah tidak valid. Muat ulang daftar.",
  "error.crm.invalidChange": "Perubahan ini tidak valid.",
  "error.crm.agentNotAllowed":
    "Agen ini tidak dapat menggunakan CRM. Pemilik atau admin dapat memberikan akses. Buka halaman CRM, klik Saran, klik tombol yang menampilkan jumlah agen, lalu aktifkan agen ini.",
  "error.crm.tooManyProposals":
    "Terlalu banyak saran yang menunggu keputusan. Tunggu hingga seseorang mengambil keputusan.",
  "error.crm.amountInvalid": "Tulis jumlah dalam bentuk angka, misalnya 129.00.",
  "error.crm.amountDecimals": "Jumlah ini memiliki terlalu banyak angka desimal untuk {currency}.",
  "error.crm.fieldPrivate": "Kolom ini bersifat pribadi. Agen tidak dapat membaca atau menggunakannya sebagai filter.",
  "error.crm.sourceOwned":
    "Stripe mengelola baris ini. Ubah di Stripe. CRM akan menerima perubahan pada sinkronisasi berikutnya.",
  "error.crm.sourceConnected": "Stripe sudah terhubung ke CRM ini.",
  "error.crm.sourceMissing": "Koneksi Stripe ini sudah tidak ada.",
  "error.crm.sourceSecretKey":
    "Ini kunci rahasia yang dapat mengubah akun Stripe Anda. Buat kunci terbatas dengan akses baca saja.",
  "error.crm.sourceInvalidKey": "Stripe tidak menerima kunci ini. Salin ulang kunci terbatas.",
  "error.crm.sourcePermission":
    "Kunci ini tidak dapat membaca pelanggan, faktur, langganan, peristiwa, dan produk. Berikan akses baca untuk semuanya.",
  "error.crm.sourceRateLimited": "Stripe menerima terlalu banyak permintaan. Coba lagi dalam satu menit.",
  "error.crm.sourceNetwork": "OpenBot tidak dapat terhubung ke Stripe. Periksa koneksi internet.",
  "error.crm.sourceFailed": "Stripe mengirim respons yang tidak dapat dibaca OpenBot. Coba lagi nanti.",
  "error.crm.sourceKeySaveFailed": "OpenBot tidak dapat menyimpan kunci Stripe di komputer ini.",
  "error.crm.off": "CRM nonaktif. Pemilik atau admin dapat mengaktifkannya di Pengaturan server > Eksperimental.",
  "error.crm.settingsSaveFailed": "OpenBot tidak dapat menyimpan pengaturan CRM di server ini.",
} as const satisfies PartialTranslation<typeof source>;
