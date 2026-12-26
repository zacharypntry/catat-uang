/* ARTA — pembaca bukti transaksi (struk.js)
   1. bacaGambar(): mengubah gambar struk menjadi teks, di HP sendiri (gambar tidak dikirim ke mana pun).
   2. uraiStruk(): mengambil nominal, tanggal, jenis, dan pihak lawan dari teks itu. */
'use strict';

(function (root) {
  /* ===================== Bagian murni: mengurai teks ===================== */
  const BULAN = { jan: 1, feb: 2, peb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8,
    sep: 9, okt: 10, oct: 10, nov: 11, nop: 11, des: 12, dec: 12 };
  const NAMA_BULAN = '(jan|feb|peb|mar|apr|mei|may|jun|jul|agu|agt|aug|sep|okt|oct|nov|nop|des|dec)[a-z]*\\.?';
  const pad = (n) => String(n).padStart(2, '0');

  /** "1.250.000,00" / "1,250,000.00" / "50.000" / "125000" -> angka rupiah bulat */
  function keAngka(s) {
    s = String(s).replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/\s/g, '');
    // Ribuan selalu 3 digit, jadi 1–2 digit terakhir pasti desimal, apa pun pemisahnya.
    // "36.000,00", "36.000.00" (sen kecil terbaca titik), "36.00000" (pemisah sen hilang)
    let m = s.match(/^(\d{1,3}(?:([.,])\d{3})+)(?:(?:[.,])(\d{1,2})|(\d{2}))?$/);
    if (m) return Math.round(Number(m[1].replace(/[.,]/g, '') + ((m[3] || m[4]) ? '.' + (m[3] || m[4]) : '')));
    m = s.match(/^(\d+)(?:[.,](\d{1,2}))?$/);
    if (m) return Math.round(Number(m[1] + (m[2] ? '.' + m[2] : '')));
    return 0;
  }

  /* Rapikan hasil pemindaian: "1. 250 .000" -> "1.250.000", "Rp.50" -> "Rp 50" */
  function rapikan(teks) {
    return String(teks || '')
      .replace(/\r/g, '')
      .replace(/(\d)[.,]{2,}(?=\d)/g, '$1.')
      .replace(/(\d)[ \t]*([.,])[ \t]*(?=\d{3}\b)/g, '$1$2')
      .replace(/\b(r ?p|bp|idr)\s*[.:\-]?\s*(?=[\dOo])/gi, 'Rp ')
      .replace(/\bt[o0][tr][ae][l1i]\b/gi, 'TOTAL') // "Toral"
      .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
  }

  const RE_UANG = /Rp ([\dOoIl][\dOoIl.,]*\d)/g;
  const RE_ANGKA_LABEL = /(?:^|\s)(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?)(?=\s|$)/g;
  const huruf = (s) => (s.match(/[a-z]/gi) || []).length;

  function cariNominal(baris) {
    const kandidat = [];
    baris.forEach((l, i) => {
      const temuan = [];
      let m;
      RE_UANG.lastIndex = 0;
      while ((m = RE_UANG.exec(l))) temuan.push(m[1]);
      // Angka tanpa "Rp" hanya dihitung bila barisnya berlabel jumlah/total
      const RE_LBL = /total|jumlah|nominal|amount|nilai|bayar|tarif|tagihan/i;
      // ... atau angkanya sendirian di bawah baris label ("Total Transaksi" / "50.000")
      if (!temuan.length && (RE_LBL.test(l) || (huruf(l) < 3 && i > 0 && RE_LBL.test(baris[i - 1])))) {
        RE_ANGKA_LABEL.lastIndex = 0;
        while ((m = RE_ANGKA_LABEL.exec(l))) temuan.push(m[1]);
      }
      temuan.forEach((t) => {
        const nilai = keAngka(t);
        if (!(nilai > 0) || nilai > 1e12) return;
        let konteks = l.replace(/Rp [\d.,OoIl]+/g, ' ');
        const sendirian = huruf(konteks) < 3;
        // "TOTAL 72.500" lalu "100.000" di bawahnya: itu uang tunai, bukan total
        const milikAtas = sendirian && i > 0 && !/\d[.,]\d{3}/.test(baris[i - 1]);
        if (milikAtas) konteks = baris[i - 1];
        const k = konteks.toLowerCase();
        let skor = 0;
        if (/total/.test(k)) skor += 50;
        // Struk kertas: "GRAND TOTAL" di bawah "TOTAL" sebelum pajak; "Total Part" + "Total Jasa" hanya bagian
        if (/grand|total ?(?:bayar|belanja|due|amount|pembayaran|tagihan|harga|biaya|transaksi)/.test(k)) skor += 15;
        if (/total ?(?:part|jasa|menu|barang|produk|qty|pcs)/.test(k)) skor -= 40;
        if (/tarif|tagihan/.test(k)) skor += 30;
        if (/liter|volume/.test(k)) skor -= 60;
        if (/po?lisi|no\.? ?pol\b/.test(k)) skor -= 100;
        if (/jumlah|nominal|amount|nilai|bayar|dibayar|transfer|pembayaran|menerima|diterima/.test(k)) skor += 30;
        if (/biaya|admin|fee|pajak|tax|tip|ppn|service/.test(k) && !/total/.test(k)) skor -= 40;
        // Struk kertas: "TOTAL DISKON", "Subtotal", "TUNAI 100.000 / KEMBALI", "TOTAL ITEM : 8"
        if (/diskon|discount|cashback|potongan|promo|hemat/.test(k)) skor -= 60;
        if (/sub.?total|sales total/.test(k)) skor -= 15;
        if (/total.*incl/.test(k)) skor += 15;
        if (/kembali|kembalian|change|\bitem\b|\bqty\b/.test(k)) skor -= 100;
        if (/saldo|balance|limit|poin|point|sisa|available/.test(k)) skor -= 100;
        if (sendirian && huruf(l) < 3 && (milikAtas || i === 0 || !/total/i.test(baris[i - 1]))) skor += 20; // angka besar sendirian (gaya QRIS / e-wallet)
        kandidat.push({ nilai, skor, i });
      });
    });
    kandidat.sort((a, b) => b.skor - a.skor || a.i - b.i);
    return kandidat.length && kandidat[0].skor > -50 ? kandidat[0].nilai : 0;
  }

  /* Struk kertas: cocokkan total dengan angka lain di struk (tunai - kembali, kartu/QRIS, subtotal + pajak,
     jumlah barang). Angka 0 pada kertas termal sering terbaca 8/6/9; hitungan ini memperbaikinya.
     Hasil: { nilai, yakin } */
  const RE_ANGKA_AKHIR = /(-?)\(?(?:Rp )?(-?)(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d{4,8})\)?$/;
  function cekHitung(baris, total) {
    let sub = 0, tunai = 0, kembali = 0, non = 0, biaya = 0, diskon = 0, bulat = 0, barang = 0, lewatTotal = false;
    baris.forEach((asli, i) => {
      const kata = asli.split(' ');
      while (kata.length > 1 && !/\d{3}/.test(kata[kata.length - 1]) && kata[kata.length - 1].length <= 4) kata.pop();
      const l = kata.join(' ').replace(/[^\d)]$/, ''); // coretan di ujung baris: "9,500 laa", "172,600 |"
      const m = l.match(RE_ANGKA_AKHIR);
      if (!m) return;
      const v = keAngka(m[3]);
      let k = l.slice(0, m.index).toLowerCase();
      if (huruf(k) < 2 && i > 0 && !/\d{3}$/.test(baris[i - 1])) k = baris[i - 1].toLowerCase();
      if (/dpp|incl|termasuk|saved|\bppn\b|npwp|saldo|\bno\b|telp|\bref\b|liter/.test(k)) return;
      if (/kembali|change/.test(k)) kembali = v;
      else if (/non ?tunai|debit|kredit|\bcard\b|kartu|\becr\b|\bq?r[i1l]s\b|gopay|\bovo\b|shopee|\bdana\b/.test(k)) non = v;
      else if (/tunai|\bcash\b|^bayar|uang/.test(k)) tunai = v;
      else if (/round|pembulatan/.test(k)) bulat += (m[1] || m[2]) ? -v : v;
      else if (/dis[ck]|hemat|potongan|voucher|promo/.test(k)) diskon += v;
      else if (/sub.?t(?:o?t|l)|sales total|harga jual/.test(k)) { sub = v; lewatTotal = true; }
      else if (/total|jumlah/.test(k)) lewatTotal = true;
      else if (/\bsvc|serv[ic]|\bpb ?[1il]\b|\btax|pajak/.test(k) && !/jasa/.test(k)) biaya += v;
      else if (!lewatTotal && huruf(k) >= 3 && !/tarif|tagihan|biaya|harga/.test(k)) barang += v;
    });
    // Pembulatan kecil ("-57") tidak punya pemisah ribuan
    baris.forEach((l) => { const m = l.match(/(?:round\w*|pembulatan)\D*?(-?)(\d{1,3})$/i); if (m) bulat += m[1] ? -m[2] : +m[2]; });
    const kas = tunai > kembali && kembali ? tunai - kembali : 0;
    const hitung = [sub, barang].filter(Boolean).map((x) => x + biaya - diskon + bulat);
    const h = [kas, non].concat(hitung).filter((x) => x > 0);
    if (h.includes(total)) return { nilai: total, yakin: true };
    // Subtotal dan jumlah barang bukan dua bukti terpisah: keduanya salah bila baris pajak tak terbaca
    const seragam = kas && (kas === non || hitung.includes(kas)) ? kas : non && hitung.includes(non) ? non : 0;
    // Selisihnya hanya digit yang sering tertukar -> pakai hasil hitungan
    const mirip = (a, b) => {
      a = String(a); b = String(b);
      return a.length === b.length && [...a].every((c, i) => c === b[i] || /^(?:[0689]{2}|[17]{2}|[38]{2}|[56]{2}|[58]{2})$/.test(c + b[i]));
    };
    const serupa = total && h.find((x) => mirip(x, total) && (x === kas || (x % 100 === 0 && total % 100 !== 0)));
    if (seragam) return { nilai: seragam, yakin: true };
    if (serupa) return { nilai: serupa, yakin: true };
    if (!total && h.length) return { nilai: h[0], yakin: false };
    return { nilai: total, yakin: false };
  }

  function cariTanggal(teks, hariIni) {
    const t = teks.toLowerCase();
    const hasil = [];
    const tambah = (d, b, th, pos) => {
      d = +d; b = +b; th = +th;
      if (th < 100) th += 2000;
      if (th >= 2600) th = +hariIni.slice(0, 4); // "2826": tahunnya salah baca
      if (d >= 60) d %= 10; // "87-12-26": angka 0 terbaca 8/6/9
      if (b >= 60) b %= 10;
      if (b < 1 || b > 12 || d < 1 || d > 31 || th < 2000 || th > 2099) return;
      const tgl = new Date(th, b - 1, d);
      if (tgl.getMonth() !== b - 1) return;
      hasil.push({ iso: th + '-' + pad(b) + '-' + pad(d), pos });
    };
    let m;
    const reA = new RegExp('(\\d{1,2})[\\s\\-.]*' + NAMA_BULAN + '[\\s\\-.,]*(\\d{4}|\\d{2})\\b', 'g');
    while ((m = reA.exec(t))) tambah(m[1], BULAN[m[2]], m[3], m.index);
    const reB = new RegExp(NAMA_BULAN + '\\s+(\\d{1,2}),?\\s+(\\d{4})', 'g');
    while ((m = reB.exec(t))) tambah(m[2], BULAN[m[1]], m[3], m.index);
    const reC = /\b(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/g;
    while ((m = reC.exec(t))) tambah(m[3], m[2], m[1], m.index);
    const reD = /\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4}|\d{2})\b/g;
    while ((m = reD.exec(t))) tambah(m[1], m[2], m[3], m.index);
    const reE = /(?<![\d.])(\d{1,2}(?=\.\d{1,2}\.\d{4})|\d{2})\.(\d{1,2}(?=\.\d{4})|\d{2})\.(\d{4}|\d{2})(?![\d.])/g;
    while ((m = reE.exec(t))) tambah(m[1], m[2], m[3], m.index);
    // "18/11 15:30:22" tanpa tahun (mis. m-BCA): tahun ini, atau tahun lalu bila jadinya di masa depan
    const reF = /\b(\d{1,2})\/(\d{1,2})(?![\/\-]?\d)\s+\d{1,2}[:.]\d{2}/g;
    const thIni = +hariIni.slice(0, 4);
    while ((m = reF.exec(t))) {
      const th = (pad(m[2]) + pad(m[1]) > hariIni.slice(5, 7) + hariIni.slice(8, 10)) ? thIni - 1 : thIni;
      tambah(m[1], m[2], th, m.index);
    }

    // Wajar: paling lama setahun lalu, paling jauh besok
    const now = new Date(hariIni + 'T00:00:00');
    const batasLama = new Date(now); batasLama.setDate(batasLama.getDate() - 400);
    const batasBaru = new Date(now); batasBaru.setDate(batasBaru.getDate() + 1);
    const wajar = hasil.filter((h) => { const d = new Date(h.iso + 'T00:00:00'); return d >= batasLama && d <= batasBaru; });
    if (!wajar.length) return '';
    const berlabel = wajar.find((h) => /tanggal|tgl|waktu|date|time/.test(t.slice(Math.max(0, h.pos - 40), h.pos)));
    return (berlabel || wajar.sort((a, b) => a.pos - b.pos)[0]).iso;
  }

  const RE_LABEL_KELUAR = /^(?:nama\s+)?(?:penerima|tujuan|kepada|merchant|nama toko|toko|penjual|beneficiary(?:\s+name)?|recipient|to|ke)\b\s*(?:name|nama)?\s*[:\-]?\s*/i;
  const RE_LABEL_MASUK = /^(?:nama\s+)?(?:pengirim|dari|from|sender)\b\s*[:\-]?\s*/i;
  const RE_LABEL_APAPUN = /^(?:nama|penerima|pengirim|tujuan|bank|rekening|no\.?|nomor|tanggal|waktu|jumlah|nominal|total|biaya|status|berita|keterangan|catatan|metode|sumber|ref|id)\b/i;

  function bersihkanNama(s) {
    s = String(s || '')
      .replace(/\b\d[\d\s\-*xX]{3,}\b/g, ' ')        // nomor rekening / telepon
      .replace(/\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9-]{8,}\b/g, ' ') // kode transaksi, mis. A-A3FBB2OGWXQRAV
      .replace(/[*?#^~“”"‘’`]+/g, ' ')
      .replace(/\b(?:bank|rek(?:ening)?|a\/n|an\.?)\b\s*$/i, '')
      .replace(/[|•·]+/g, ' ')
      .replace(/\s+-\s*$/, '')
      .replace(/^[\s:\-–—]+|[\s:\-–—,.]+$/g, '')
      .replace(/\s+/g, ' ').trim();
    if (huruf(s) < 2) return '';
    if (s === s.toUpperCase() && s.length > 3) {
      s = s.toLowerCase().replace(/(^|[\s(\-&/])([a-z])/g, (_, a, b) => a + b.toUpperCase())
        .replace(/\b(Pt|Cv|Tbk|Qris|Pln|Bpjs)\b/g, (w) => w.toUpperCase());
    }
    return s.slice(0, 40);
  }

  // Kalimat keterangan, bukan nama: "Penerima setelah transaksi berhasil..."
  const RE_BUKAN_NAMA = /^(?:setelah|sebelum|akan|sudah|telah|belum|yang|dan|atau|jika|bila|untuk|dengan|dalam|pada|oleh|adalah|tidak|dapat|bisa|harus)\b/i;
  /* blu: nama sendiri / "bluAccount" / nama penerima. Ikon di kiri nama terbaca sebagai 1–2 huruf nyasar ("B", "mn") */
  function pihakBlu(baris) {
    const i = baris.findIndex((l) => /\bb[il1]u ?acc?ount\b/i.test(l));
    if (i < 0) return '';
    const l = (baris[i + 1] || '').replace(/^\W+bca\s+/i, '').replace(/^\W*(?:[A-Za-z]|[a-z]{2})\W*\s+(?=\w)/, '');
    return /^(?:tgl|tanggal|tipe|no\.?|lokasi)\b/i.test(l) ? '' : bersihkanNama(l);
  }
  function cariPihak(baris, masuk) {
    const blu = masuk ? '' : pihakBlu(baris);
    if (blu) return blu;
    const label = masuk ? RE_LABEL_MASUK : RE_LABEL_KELUAR;
    for (let i = 0; i < baris.length; i++) {
      const l = baris[i];
      if (!label.test(l)) continue;
      let nilai = bersihkanNama(l.replace(label, ''));
      if (RE_BUKAN_NAMA.test(nilai)) continue;
      if (!nilai && baris[i + 1] && !RE_LABEL_APAPUN.test(baris[i + 1]) && !/Rp \d/.test(baris[i + 1])) {
        nilai = bersihkanNama(baris[i + 1]);
      }
      if (nilai && !RE_BUKAN_NAMA.test(nilai)) return nilai;
    }
    // Tanpa label (gaya blu, kartu debit): nama tepat di atas baris kartu/rekening. Ambil yang terakhir
    // (yang pertama biasanya pemilik rekening sendiri).
    const RE_KARTU = /\b(?:card|kartu|debit|kredit|credit|rekening|account)\b.*(?:[•·.*xX]{3,}|\d{4})|(?:[•·.*]{3,}\s*){2,}\d{3,4}/i;
    let calon = '';
    for (let i = 1; i < baris.length; i++) {
      if (!RE_KARTU.test(baris[i]) || RE_LABEL_APAPUN.test(baris[i - 1]) || /Rp \d/.test(baris[i - 1])) continue;
      const n = bersihkanNama(baris[i - 1].replace(/^[^A-Za-z0-9]*[A-Z]\s+(?=[A-Z][A-Za-z]{2})/, ''));
      if (n) calon = n;
    }
    if (calon) return calon;
    const kalimat = baris.join(' ').match(masuk
      ? /\b(?:dari|from)\s+([A-Za-z][A-Za-z .'&]{2,40})/
      : /\b(?:ke|kepada|to)\s+([A-Z][A-Za-z .'&]{2,40})/);
    return kalimat ? bersihkanNama(kalimat[1]) : '';
  }

  function cariBerita(baris) {
    const re = /^(?:berita|keterangan|catatan|remarks?|deskripsi|description|pesan|note|notes)\b(?:\s+transfer)?\s*[:\-]?\s*/i;
    for (let i = 0; i < baris.length; i++) {
      if (!re.test(baris[i])) continue;
      let v = baris[i].replace(re, '').trim();
      if (!v && baris[i + 1] && !RE_LABEL_APAPUN.test(baris[i + 1])) v = baris[i + 1].trim();
      if (v && huruf(v) >= 2 && !/^[-–]+$/.test(v)) return v.slice(0, 60);
    }
    return '';
  }

  // Bukan nama toko: alamat, judul struk, data kasir
  const RE_BUKAN_TOKO = /\d{3}|\d{1,2}[\/:.\-]\d{2}|^(?:jl|jln|in|jalan|npwp|telp|tgl|tanggal|date|waktu|no|nota|bon|kasir|cashier|struk|kwitansi|receipt|bill|invoice|guest|customer|pembayaran|total|table|meja|room|shift|cabang|mall?|stasiun|pasar|gedung|gerbang|masuk|call|cetak|selamat|nama|idpel|taxi|lebih)\b|\b(?:jl|jalan|tower|apart\w*|kota|city|squ?are|sguare|blok|ruko|lantai|lt|raya|mall|plaza|stasiun|kav)\b|^(?:bca|mandiri|bri|bni|bsi|cimb|cimb niaga|permata|danamon|debit.*|qris)$/i;
  /* Nama toko di struk kertas: baris atas pertama yang bukan alamat. */
  function namaToko(baris) {
    const semua = baris.join('\n');
    // Harga BBM / tagihan listrik: nama di struknya sering hanya nomor SPBU atau tidak ada
    if (/\bspbu\b|pertama(?:x|k)|pertalite|\bbbm\b|pertamina/i.test(semua)) return 'SPBU ' + (/shell/i.test(semua) ? 'Shell' : /\bvivo\b/i.test(semua) ? 'Vivo' : 'Pertamina');
    if (/\bpln\b|idpel|stroom|jml kwh/i.test(semua)) return '';
    // Logo sering terbaca acak: utamakan baris yang namanya muncul lagi di struk (mis. akun media sosial)
    const rapat = (x) => x.toLowerCase().replace(/[^a-z]/g, '');
    const isi = rapat(semua);
    const calon = baris.slice(0, 5).map((l, i) => {
      const r = rapat(l);
      const kata = Math.max.apply(null, l.split(/\s+/).map((w) => w.replace(/[^a-z]/gi, '').length));
      const ulang = r.length >= 5 && isi.indexOf(r) !== isi.lastIndexOf(r) ? 10 : 0;
      return { l, skor: Math.min(kata, 6) + ulang - i * 2, ok: kata >= 3 && huruf(l) >= 4 && huruf(l) >= l.replace(/\s/g, '').length * 0.7 && !RE_BUKAN_TOKO.test(l.replace(/^[^a-z\d]+/i, '')) };
    }).filter((x) => x.ok);
    if (!calon.length) return '';
    const nama = calon.reduce((m, x) => (x.skor > m.skor ? x : m)).l;
    // Kepala struk terpotong OCR ("otivat ion Coffee"), versi utuhnya di bawah ("Motivationcoffee.id")
    const r = rapat(nama);
    const utuh = r.length >= 5 && semua.split(/\s+/).map((w) => w.replace(/\.(id|com|co)$/i, '')).find((w) => {
      const rw = rapat(w); return rw !== r && rw.indexOf(r) !== -1 && rw.length <= r.length + 3;
    });
    return bersihkanNama(utuh ? utuh.replace(/[^a-z]/gi, '').replace(/^./, (c) => c.toUpperCase()) : nama);
  }

  /** teks hasil pemindaian -> { nominal, tanggal, jenis, pihak, catatan } */
  function uraiStruk(teks, hariIni) {
    const baris = rapikan(teks);
    const semua = baris.join('\n');
    const masuk = /dana masuk|uang masuk|transfer masuk|(?:kamu|anda|telah)\s+menerima|diterima dari|received from|incoming transfer|money received/i.test(semua);
    // Bukti dari aplikasi bank/dompet digital, bukan struk kertas
    const aplikasi = /bca ?digital|b[il1]u ?acc?ount|berhasil|sukses|transfer|top ?up|rekening|virtual account|mobile banking/i.test(semua);
    const kertas = !/bca ?digital/i.test(semua) && /tunai|kembali|sub.?t(?:o?t|l)|kasir|cashier|terima ?kasih|thank you|harga jual|\bmeja\b|\btable\b|\bppn\b|\bnpwp\b|\bpb1\b|grand total|total (?:due|item|belanja)|\bchange\b|\bnota\b|kwitansi|po?lisi|spbu|liter|gerbang|\bgol\b|terminal|customer copy|\bresi\b|\btaxi\b|studio|\broom\b|\blunas\b|jumlah bayar|golongan|\btrx\b|dine in|tanda terima|\btelp\b|^jl\b|selamat/im.test(semua);
    let pihak = kertas && !aplikasi && !masuk ? namaToko(baris) : '';
    if (!pihak) pihak = cariPihak(baris, masuk);
    if (!pihak && (kertas || !aplikasi) && !masuk) pihak = namaToko(baris);
    const berita = cariBerita(baris);
    const qris = /\b[qgo0]r[i1l]s\b/i.test(semua); // "GRIS"/"0RIS": salah baca umum untuk QRIS
    const transfer = /transfer|pindah dana|kirim uang/i.test(semua);
    let catatan = '';
    if (pihak) catatan = masuk ? 'Dari ' + pihak : qris ? 'QRIS ' + pihak : transfer ? 'Transfer ke ' + pihak : pihak;
    else if (qris) catatan = 'Pembayaran QRIS';
    else {
      const jenisBayar = [[/tagihan listrik|tag pln|idpel/i, 'Tagihan listrik PLN'], [/token|stroom|prabayar|\bpln\b/i, 'Token listrik PLN'], [/pulsa|paket data|kuota/i, 'Pulsa/paket data'],
        [/top ?up|isi saldo/i, 'Top up saldo'], [/bpjs/i, 'BPJS'], [/virtual account/i, 'Pembayaran virtual account']]
        .find((j) => j[0].test(semua));
      if (jenisBayar) catatan = jenisBayar[1];
    }
    if (berita && berita.toLowerCase() !== pihak.toLowerCase()) catatan += (catatan ? ' (' + berita + ')' : berita);
    let nominal = cariNominal(baris), yakin = true;
    if (!aplikasi) ({ nilai: nominal, yakin } = cekHitung(baris, nominal));
    if (kertas && nominal < 500) nominal = 0; // "38" dari "38.000" yang terpotong
    return {
      nominal,
      yakin, // false: struk kertas yang totalnya tidak bisa dicocokkan dengan angka lain
      tanggal: cariTanggal(semua, hariIni),
      jenis: masuk ? 'pemasukan' : 'pengeluaran',
      pihak: pihak,
      catatan: catatan.slice(0, 300),
    };
  }

  /** Kategori yang dulu dipakai untuk pihak yang sama (transaksi terbaru menang) */
  function tebakKategori(list, jenis, pihak) {
    const p = String(pihak || '').toLowerCase();
    if (p.length < 3) return '';
    let hit = null;
    list.forEach((x) => {
      if (x.jenis !== jenis || String(x.catatan || '').toLowerCase().indexOf(p) === -1) return;
      if (!hit || x.tanggal >= hit.tanggal) hit = x;
    });
    return hit ? hit.kategori : '';
  }

  /** Transaksi serupa yang sudah tercatat (cegah struk yang sama dicatat dua kali) */
  function cariKembar(list, d) {
    return list.find((x) => x.jenis === d.jenis && x.tanggal === d.tanggal && Number(x.nominal) === Number(d.nominal) &&
      (!d.pihak || String(x.catatan || '').toLowerCase().indexOf(d.pihak.toLowerCase()) !== -1)) || null;
  }

  /* ===================== Bagian browser: gambar -> teks ===================== */
  const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';
  let muatPustaka = null, pekerja = null, timerTidur = null;

  function pustaka() {
    if (root.Tesseract) return Promise.resolve(root.Tesseract);
    if (!muatPustaka) {
      muatPustaka = new Promise((ok, gagal) => {
        const s = document.createElement('script');
        s.src = TESSERACT_URL; s.async = true;
        s.onload = () => ok(root.Tesseract);
        s.onerror = () => { muatPustaka = null; gagal(new Error('Pembaca struk belum bisa dimuat. Periksa koneksi internet.')); };
        document.head.appendChild(s);
      });
    }
    return muatPustaka;
  }

  let laporProgres = () => {};
  async function siapkanPekerja() {
    if (pekerja) return pekerja;
    const T = await pustaka();
    pekerja = T.createWorker('ind', 1, {
      logger: (m) => { if (m.status === 'recognizing text') laporProgres(m.progress); },
    }).catch((e) => { pekerja = null; throw e; });
    return pekerja;
  }

  /* Ambang pemisah terang/gelap terbaik dari sebaran kecerahan (metode Otsu) */
  function otsu(hist, n) {
    let jumlah = 0, wB = 0, sB = 0, maks = 0, t = 130;
    hist.forEach((v, i) => { jumlah += i * v; });
    for (let i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue;
      if (wB === n) break;
      sB += i * hist[i];
      const beda = sB / wB - (jumlah - sB) / (n - wB), v = wB * (n - wB) * beda * beda;
      if (v > maks) { maks = v; t = i; }
    }
    return t;
  }
  /* Foto kertas: bagi tiap titik dengan kecerahan kertas di sekitarnya, supaya bayangan hilang dan tinta pudar menebal */
  function ratakanCahaya(px, w, h) {
    const K = Math.max(8, Math.round(w / 40)), gw = Math.ceil(w / K), gh = Math.ceil(h / K);
    const petak = new Float32Array(gw * gh);
    const nilai = [];
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      nilai.length = 0;
      for (let y = gy * K; y < Math.min(h, gy * K + K); y += 2) for (let x = gx * K; x < Math.min(w, gx * K + K); x += 2) nilai.push(px[(y * w + x) * 4]);
      nilai.sort((a, b) => a - b);
      petak[gy * gw + gx] = nilai[Math.floor(nilai.length * 0.85)] || 1;
    }
    const at = (x, y) => petak[Math.max(0, Math.min(gh - 1, y)) * gw + Math.max(0, Math.min(gw - 1, x))];
    for (let y = 0; y < h; y++) {
      const fy = (y + 0.5) / K - 0.5, y0 = Math.floor(fy), ty = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = (x + 0.5) / K - 0.5, x0 = Math.floor(fx), tx = fx - x0;
        const latar = (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
        const i = (y * w + x) * 4, r = px[i] / Math.max(latar, 1);
        px[i] = px[i + 1] = px[i + 2] = Math.max(0, Math.min(255, (r - 0.35) / 0.55 * 255));
      }
    }
  }

  /* Gambar -> kanvas abu-abu; tangkapan layar mode gelap dibalik jadi teks gelap di latar terang */
  async function siapkanGambar(file, lebarFoto) {
    let src;
    if (root.createImageBitmap) {
      try { src = await createImageBitmap(file); } catch (e) { src = null; }
    }
    if (!src) {
      src = await new Promise((ok, gagal) => {
        const img = new Image();
        img.onload = () => ok(img);
        img.onerror = () => gagal(new Error('Gambar tidak bisa dibuka.'));
        img.src = URL.createObjectURL(file);
      });
    }
    const W0 = src.width, H0 = src.height;
    // Analisis cepat di kanvas kecil: mode gelap? dan di mana kertas putihnya (foto struk kertas di atas meja)?
    const aw = 240, ah = Math.max(1, Math.round(H0 * aw / W0));
    const a = document.createElement('canvas'); a.width = aw; a.height = ah;
    const actx = a.getContext('2d', { willReadFrequently: true });
    actx.drawImage(src, 0, 0, aw, ah);
    const ap = actx.getImageData(0, 0, aw, ah).data;
    const terang = new Uint8Array(aw * ah), kecil = new Uint8Array(aw * ah), hist = new Array(256).fill(0); let gelap = 0;
    for (let k = 0, i = 0; i < ap.length; i += 4, k++) {
      const y = 0.299 * ap[i] + 0.587 * ap[i + 1] + 0.114 * ap[i + 2];
      if (y < 60) gelap++;
      if (y > 130) terang[k] = 1;
      // Kanal terkecil: kertas putih tetap tinggi walau kena bayangan, meja kayu (cokelat) rendah
      hist[kecil[k] = Math.min(ap[i], ap[i + 1], ap[i + 2])]++;
    }
    const foto = Math.max.apply(null, hist) < aw * ah * 0.2; // tangkapan layar didominasi satu warna persis
    const batas = foto ? Math.min(130, otsu(hist, aw * ah)) : 0;
    if (foto) for (let k = 0; k < kecil.length; k++) terang[k] = kecil[k] > batas ? 1 : 0;
    const balik = gelap / (aw * ah) > 0.6; // layar mode gelap: hampir semuanya gelap
    let sx = 0, sy = 0, sw = W0, sh = H0;
    if (!balik) {
      const kol = (x) => { let n = 0; for (let y = 0; y < ah; y++) n += terang[y * aw + x]; return n / ah; };
      let x0 = 0, x1 = aw - 1;
      while (x0 < aw && kol(x0) < 0.3) x0++;
      while (x1 > x0 && kol(x1) < 0.3) x1--;
      const bar = (y) => { let n = 0; for (let x = x0; x <= x1; x++) n += terang[y * aw + x]; return n / (x1 - x0 + 1); };
      let y0 = 0, y1 = ah - 1;
      while (y0 < ah && bar(y0) < 0.5) y0++;
      while (y1 > y0 && bar(y1) < 0.5) y1--;
      // Potong hanya bila jelas ada kertas yang lebih kecil dari fotonya (tangkapan layar tidak terpotong)
      if (x1 - x0 > aw * 0.15 && y1 - y0 > ah * 0.15 && (x1 - x0) * (y1 - y0) < aw * ah * 0.8) {
        const mx = aw * 0.04, my = ah * 0.02, k = W0 / aw;
        sx = Math.max(0, (x0 - mx) * k); sy = Math.max(0, (y0 - my) * k);
        sw = Math.min(W0, (x1 + mx) * k) - sx; sh = Math.min(H0, (y1 + my) * k) - sy;
      }
    }
    const skala = Math.min(lebarFoto ? lebarFoto / sw : sw < 900 ? 900 / sw : 1400 / Math.max(sw, 1400), 3);
    const w = Math.round(sw * skala), h = Math.round(sh * skala);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h), px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const y = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      px[i] = px[i + 1] = px[i + 2] = balik ? 255 - y : y;
    }
    c.foto = foto && !balik;
    if (c.foto) ratakanCahaya(px, w, h);
    ctx.putImageData(data, 0, 0);
    return c;
  }

  /** file gambar -> teks. onProgres(0..1) dipanggil selama membaca. */
  async function bacaGambar(file, onProgres) {
    clearTimeout(timerTidur);
    laporProgres = onProgres || (() => {});
    const w = await siapkanPekerja();
    const baca = async (lebarFoto) => {
      const kanvas = await siapkanGambar(file, lebarFoto);
      const hasil = await w.recognize(kanvas, {}, { text: true, blocks: true });
      if (kanvas.foto) betulkanNol(hasil.data, kanvas);
      return { foto: kanvas.foto, teks: teksTanpaSenKecil(hasil.data, kanvas.foto) || hasil.data.text || '' };
    };
    let hasil = await baca();
    if (hasil.foto) {
      // Total kosong atau janggal ("58.588")? Baca sekali lagi lebih besar, pakai yang lebih meyakinkan
      const nilai = (t) => { const r = uraiStruk(t, new Date().toISOString().slice(0, 10)); return { r, skor: (r.nominal && r.yakin ? 4 : 0) + (r.nominal ? 2 : 0) + (r.nominal && r.nominal % 100 === 0 ? 1 : 0) }; };
      const n1 = nilai(hasil.teks);
      if (n1.skor < 3) { const ulang = await baca(1900); if (nilai(ulang.teks).skor > n1.skor) hasil = ulang; }
    }
    // Lepas memori bila 2 menit tidak dipakai
    timerTidur = setTimeout(() => { if (pekerja) { pekerja.then((x) => x.terminate()).catch(() => {}); pekerja = null; } }, 120000);
    return hasil.teks;
  }

  /* Banyak aplikasi bank menulis sen dengan huruf kecil ("Rp 5.000,00" dengan ",00" mini). Pembaca teks
     sering salah membacanya jadi ".000", sehingga Rp 5.000 terbaca Rp 5.000.000. Di sini digit di ujung
     angka yang tingginya jauh lebih kecil dari digit lain dibuang, beserta pemisah di depannya. */
  function buangSenKecil(word) {
    const sym = word.symbols || [];
    const isDigit = (t) => /^[0-9Oo]$/.test(t);
    const tinggi = (x) => x.bbox.y1 - x.bbox.y0;
    const digit = sym.filter((x) => isDigit(x.text));
    if (digit.length < 3) return word.text;
    const acuan = Math.max.apply(null, digit.map(tinggi));
    const kecil = (x) => isDigit(x.text) && (tinggi(x) < acuan * 0.75 || x.is_superscript);
    const potong = (n) => sym.slice(0, n).map((x) => x.text).join('').replace(/[.,]+$/, '');
    const adaBesar = (n) => sym.slice(0, n).some((x) => isDigit(x.text) && !kecil(x));

    // 1) Kelompok setelah pemisah terakhir berisi digit kecil -> seluruh kelompok itu sen
    //    (pembaca kadang menyisipkan digit palsu berukuran normal di antaranya)
    let sep = -1;
    for (let i = sym.length - 1; i >= 0; i--) { if (/^[.,]$/.test(sym[i].text)) { sep = i; break; } }
    if (sep > 0) {
      const ekor = sym.slice(sep + 1).filter((x) => isDigit(x.text));
      if (ekor.length >= 1 && ekor.length <= 3 && ekor.some(kecil) && adaBesar(sep)) return potong(sep);
    }
    // 2) Sen kecil menempel tanpa pemisah ("5.00000"): buang deretan digit kecil di ujung
    let i = sym.length - 1, n = 0;
    while (i >= 0 && kecil(sym[i])) { n++; i--; }
    if (n >= 1 && n <= 3 && adaBesar(i + 1)) return potong(i + 1);
    return word.text;
  }
  /* Angka 0 bercoret/bertitik khas mesin kasir sering terbaca 8. Pinggang angka 8 menjorok ke dalam, sisi angka 0 lurus.
     Ambang 0,12 dari pengukuran 300 angka di 5 jenis huruf: 82% nol pulih, <1% angka 8 asli berubah. */
  function sebenarnyaNol(px, W, b) {
    const tinta = (x, y) => px[(y * W + x) * 4] < 128;
    let l = 1e9, r = -1, t = 1e9, u = -1;
    for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) if (tinta(x, y)) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); u = Math.max(u, y); }
    const w = r - l + 1, h = u - t + 1;
    if (w < 6 || h < 12) return false;
    const inset = [0.46, 0.5, 0.54].map((f) => {
      const y = Math.round(t + f * (h - 1)); let a = l, c = r;
      while (a <= r && !tinta(a, y)) a++;
      while (c >= l && !tinta(c, y)) c--;
      return (a - l + r - c) / w;
    }).sort((x, y) => x - y);
    return inset[1] <= 0.12;
  }
  function betulkanNol(data, kanvas) {
    const W = kanvas.width, px = kanvas.getContext('2d').getImageData(0, 0, W, kanvas.height).data;
    (data.blocks || []).forEach((bl) => bl.paragraphs.forEach((pa) => pa.lines.forEach((ln) => ln.words.forEach((w) => {
      if (!/\d/.test(w.text) || !w.symbols) return;
      w.symbols.forEach((x) => { if (x.text === '8' && sebenarnyaNol(px, W, x.bbox)) x.text = '0'; });
      w.text = w.symbols.map((x) => x.text).join('');
    }))));
  }
  function teksTanpaSenKecil(data, foto) {
    if (!data || !data.blocks || !data.blocks.length) return '';
    const baris = [];
    data.blocks.forEach((bl) => (bl.paragraphs || []).forEach((pa) => (pa.lines || []).forEach((ln) => {
      if (foto && ln.confidence < 35 && !/\d/.test(ln.text || '')) return; // coretan/tepi meja yang terbaca huruf
      baris.push((ln.words || []).map((w) => (/\d/.test(w.text) && w.symbols ? buangSenKecil(w) : w.text)).join(' '));
    })));
    return baris.join('\n');
  }

  const VERSI = 6;
  const api = { VERSI, keAngka, uraiStruk, tebakKategori, cariKembar, bacaGambar, siapkanPekerja };
  if (typeof module !== 'undefined') module.exports = api;
  root.Struk = api;
})(typeof window !== 'undefined' ? window : globalThis);
