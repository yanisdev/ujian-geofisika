/* =====================================================================
   SIGAP Exam v7 — lapisan data Firebase (dipakai index.html & admin.html)
   Developed by Yanis Mawardinur
   ===================================================================== */
const V = '12.19.0';
const G = 'https://www.gstatic.com/firebasejs/' + V + '/';
const [{ initializeApp }, A, F] = await Promise.all([
  import(G + 'firebase-app.js'), import(G + 'firebase-auth.js'), import(G + 'firebase-firestore.js')
]);

export const firebaseConfig = {
  apiKey: 'AIzaSyCvzQJcKmLfpX4TrH6-fgoZNwssgFz-Boo',
  authDomain: 'sigap-exam.firebaseapp.com',
  projectId: 'sigap-exam',
  storageBucket: 'sigap-exam.firebasestorage.app',
  messagingSenderId: '870938093125',
  appId: '1:870938093125:web:4a6bbbeeb3ba663133e52c'
};
// URL Apps Script "SIGAP Exam Firebase" (foto bukti, nilai, ekspor ke Sheet)
export const GAS_URL = 'https://script.google.com/macros/s/AKfycbwA8gkB4gazPWcaqvvNgIaY8OzsLK7ZxxQMsIpLEOnxJCmsYfmeOb_45Q26fORcaxGL/exec';

// Dua "aplikasi" Firebase terpisah: dosen (login Google) dan mahasiswa (login anonim).
// Halaman mahasiswa & Panel Dosen ada di alamat yang sama, jadi tanpa ini login mahasiswa
// akan MENIMPA login dosen di peramban yang sama (aksi dosen lalu ditolak).
const app = initializeApp(firebaseConfig);
const auth = A.getAuth(app);
const db = F.initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
const appM = initializeApp(firebaseConfig, 'mahasiswa');
const authM = A.getAuth(appM);
const dbM = F.initializeFirestore(appM, { experimentalAutoDetectLongPolling: true });
const { doc, getDoc, getDocFromServer, setDoc, updateDoc, deleteDoc, writeBatch, collection, getDocs, query, where,
        serverTimestamp, increment, onSnapshot, getCountFromServer, deleteField } = F;
export { db, auth, dbM, authM, F, A };

const sleep = ms => new Promise(r => setTimeout(r, ms));
const errS = (pesan, kode) => Object.assign(new Error(pesan), { server: true, kode: kode || '' });
const ditolak = e => e && (e.code === 'permission-denied' || /permission/i.test(e.message || ''));
const ms = t => (t && t.toMillis) ? t.toMillis() : (Number(t) || 0);

/** Kirim ke Apps Script (dengan token login Firebase). */
export async function gas(action, data, tries = 1, olehDosen = false, batasMs = 20000) {
  let last;
  const au = olehDosen ? auth : authM;
  for (let i = 0; i < tries; i++) {
    try {
      const idToken = au.currentUser ? await au.currentUser.getIdToken() : '';
      const ctl = new AbortController(), batas = setTimeout(() => ctl.abort(), batasMs);   // jangan menunggu selamanya
      let j;
      try {
        const r = await fetch(GAS_URL, { method: 'POST', body: JSON.stringify(Object.assign({ action, idToken }, data)), signal: ctl.signal });
        j = await r.json();
      } finally { clearTimeout(batas); }
      if (!j.ok) throw errS(j.error || 'Gagal', j.kode);
      return j;
    } catch (e) {
      last = e;
      if (e.server && e.kode) throw e;
      if (i < tries - 1) await sleep(Math.min(12000, 1500 * Math.pow(1.7, i)) * (0.5 + Math.random()));
    }
  }
  throw last;
}

/* ============================ MAHASISWA ============================ */
const DIHITUNG = ['pindah_tab', 'fokus_hilang', 'printscreen', 'shortcut_screenshot', 'keluar_fullscreen', 'split_screen',
  'kamera_mati', 'kamera_tertutup', 'peserta_tidak_terlihat', 'orang_lain', 'hp_terdeteksi', 'menunduk_menoleh', 'kamera_virtual'];
const M = { kode: '', nim: '', nama: '', u: null, pel: 0, deadline: 0, offset: 0, dengar: null };
const ref = (...p) => doc(dbM, 'ujian', M.kode, ...p);

export async function masukAnonim() {
  await (authM.authStateReady ? authM.authStateReady() : sleep(300));
  if (authM.currentUser) return authM.currentUser;
  try { return (await A.signInAnonymously(authM)).user; }
  catch (e) {
    if (/too-many-requests/.test(e.code || e.message)) throw errS('Terlalu banyak perangkat baru dari jaringan yang sama. Tunggu sebentar lalu coba lagi, atau gunakan data seluler. Pengawas dapat menaikkan kuota di Firebase.', 'KUOTA');
    throw e;
  }
}
/** Selisih jam perangkat terhadap jam server (tulis lalu baca stempel waktu server). */
async function jamServer(uid) {
  const r = doc(dbM, 'jam', uid);
  await setDoc(r, { t: serverTimestamp() });
  const x = await getDocFromServer(r);
  return ms(x.data().t) || Date.now();
}
function acak(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

async function mhsStart(d) {
  const kode = String(d.token || '').trim().toUpperCase(), nim = String(d.nim || '').trim();
  if (!kode) throw errS('Token ujian wajib diisi.');
  if (!nim) throw errS('NIM wajib diisi.');
  if (!/^[A-Z0-9-]{4,20}$/.test(kode)) throw errS('Token ujian tidak dikenal. Periksa kembali token dari pengawas.');
  if (/[\/.#$\[\]]/.test(nim)) throw errS('NIM tidak valid.');
  const user = await masukAnonim();
  M.kode = kode; M.nim = nim;
  const us = await getDoc(doc(dbM, 'ujian', kode));
  if (!us.exists()) throw errS('Token ujian tidak dikenal. Periksa kembali token dari pengawas.');
  const u = M.u = us.data();
  if (!u.aktif) throw errS('Ujian belum dibuka oleh dosen.');
  const kini = Date.now();
  if (u.buka && kini < u.buka - 60000) throw errS('Ujian baru dibuka pada ' + new Date(u.buka).toLocaleString('id-ID') + '.');
  if (u.tutup && kini > u.tutup + 60000) throw errS('Ujian sudah ditutup.');
  const ps = await getDoc(ref('peserta', nim));
  if (!ps.exists()) throw errS('NIM ' + nim + ' tidak terdaftar sebagai peserta ujian ini.');
  const nama = M.nama = ps.data().nama || nim;
  if (u.wajibSeb && d.perangkat === 'laptop' && !d.seb) throw errS('Peserta yang memakai laptop wajib membuka ujian melalui Safe Exam Browser.');

  const t0 = Date.now(), sNow = await jamServer(user.uid);
  M.offset = sNow - (t0 + Date.now()) / 2;
  const sRef = ref('sesi', nim);
  let s = null, baru = false;
  try { const x = await getDocFromServer(sRef); s = x.exists() ? x.data() : null; }
  catch (e) {
    if (!ditolak(e)) throw e;
    // Sesi NIM ini milik peramban/perangkat lain → masuk ulang (bila diizinkan)
    if (!u.masukUlang) throw errS('NIM ini sudah memulai ujian di perangkat lain dan masuk ulang tidak diizinkan. Hubungi pengawas.');
    try { await updateDoc(sRef, { uid: user.uid, perangkat: d.perangkat || '', aktif: serverTimestamp() }); }
    catch (e2) { if (ditolak(e2)) throw errS('Anda sudah menyelesaikan ujian ini.', 'SELESAI'); throw e2; }
    s = (await getDocFromServer(sRef)).data();
  }
  if (!s) {
    // Sesi baru: pilih soal (bank soal: sebagian saja), acak urutan & pilihan
    let daftar = (u.daftar || []).map((x, i) => Object.assign({ i }, x));
    const kom = u.komposisi || {}, nKom = (kom.mudah || 0) + (kom.sedang || 0) + (kom.sulit || 0);
    if (nKom > 0) {   // komposisi tingkat kesulitan: tiap mahasiswa mendapat N mudah + N sedang + N sulit secara acak
      let pilih = [];
      ['mudah', 'sedang', 'sulit'].forEach(t => { if (kom[t] > 0) pilih = pilih.concat(acak(daftar.filter(x => x.t === t)).slice(0, kom[t])); });
      daftar = u.acakSoal ? acak(pilih) : pilih.sort((a, b) => a.i - b.i);
    } else {
      if (u.acakSoal || (u.jumlahSoal > 0 && u.jumlahSoal < daftar.length)) acak(daftar);
      if (u.jumlahSoal > 0 && u.jumlahSoal < daftar.length) daftar = daftar.slice(0, u.jumlahSoal);
    }
    if (!daftar.length) throw errS('Soal ujian belum tersedia.');
    const urutan = daftar.map(x => ({ id: String(x.id), o: (u.acakOpsi && x.o && x.o.length) ? acak(x.o.slice()) : (x.o || []) }));
    let deadline = Date.now() + M.offset + u.durasi * 60000 - 3000;   // jam server; dibatasi lagi oleh aturan server
    if (u.tutup) deadline = Math.min(deadline, u.tutup);
    const b = writeBatch(dbM);
    b.set(sRef, { uid: user.uid, nim, nama, status: 'AKTIF', perangkat: d.perangkat || '', mulai: serverTimestamp(),
      deadline: Math.floor(deadline), urutan, jawaban: {}, soalKe: 1, qstart: Date.now(), pelanggaran: 0,
      aktif: serverTimestamp(), selesai: null, alasan: '' });
    b.set(ref('akses', user.uid), { nim, waktu: serverTimestamp() });
    try { await b.commit(); baru = true; }
    catch (e) {
      if (!ditolak(e)) throw e;
      // Bisa jadi bersamaan diklik dua kali / sesi baru saja dibuat: baca ulang
      const x = await getDocFromServer(sRef).catch(() => null);
      if (x && x.exists()) s = x.data();
      else throw errS('Tidak bisa memulai ujian (jam perangkat salah atau ujian ditutup). Periksa jam di perangkat Anda lalu coba lagi.');
    }
    if (baru) s = (await getDocFromServer(sRef)).data();
  } else {
    if (s.status !== 'AKTIF') throw errS('Anda sudah menyelesaikan ujian ini.', 'SELESAI');
    await setDoc(ref('akses', user.uid), { nim, waktu: serverTimestamp() }).catch(() => {});
  }
  if (s.status !== 'AKTIF') throw errS('Anda sudah menyelesaikan ujian ini.', 'SELESAI');
  const serverNow = Date.now() + M.offset;
  M.deadline = s.deadline; M.pel = s.pelanggaran || 0;
  if (serverNow > s.deadline + 120000) {
    await mhsSubmit({ alasan: 'Otomatis: waktu habis (peserta keluar)' }).catch(() => {});
    throw errS('Waktu ujian Anda sudah habis. Jawaban yang tersimpan telah dikumpulkan.', 'HABIS');
  }
  if (!baru) {   // muat ulang di peramban yang sama selalu boleh; dari perangkat lain perlu izin "masuk ulang"
    mhsLog({ jenis: ['masuk_ulang'], detail: String(d.ua || '').slice(0, 200), soal: s.soalKe }).catch(() => {});
  }
  const paket = (await getDoc(ref('paket', 'soal'))).data() || {};
  const peta = {}; (paket.soal || []).forEach(q => { peta[q.id] = q; });
  const questions = s.urutan.filter(x => peta[x.id]).map(x => {
    const q = peta[x.id];
    const opsi = (x.o && x.o.length ? x.o : (q.opsi || []).map(o => o.k)).map(k => (q.opsi || []).find(o => o.k === k)).filter(Boolean);
    return { id: q.id, tipe: q.tipe, teks: q.teks, gambar: q.gambar || '', waktu: q.waktu || u.perSoal || 0, opsi };
  });
  return { ok: true, sessionId: kode + '/' + nim, nim, nama, judul: u.judul, mk: u.mk, serverNow, deadline: s.deadline,
    qStart: s.qstart || serverNow, index: (s.soalKe || 1) - 1, maks: u.maks, bolehKembali: !!u.bolehKembali,
    snapshot: u.snapshot || 90, ai: !!u.ai, lihatDetik: u.lihatDetik || 3, peringatan: u.peringatan || 5,
    batasBawah: u.batasBawah || 25, batasSamping: u.batasSamping || 25,
    pelanggaran: s.pelanggaran || 0, jawaban: s.jawaban || {}, questions };
}

async function mhsSave(d) {
  const upd = { aktif: serverTimestamp() };
  Object.keys(d.jawaban || {}).forEach(k => { upd['jawaban.' + k] = d.jawaban[k]; });
  if (d.index !== undefined && d.index !== null) upd.soalKe = (Number(d.index) || 0) + 1;
  try { await updateDoc(ref('sesi', M.nim), upd); }
  catch (e) {
    if (ditolak(e)) {
      const nowS = Date.now() + M.offset;
      if (nowS > M.deadline + 60000) throw errS('Waktu ujian sudah habis.', 'HABIS');
      throw errS('Sesi ini sudah selesai atau dipakai di perangkat lain.', 'SELESAI');
    }
    throw e;
  }
  return { ok: true, tersimpan: Object.keys(d.jawaban || {}).length };
}

async function mhsNext(d) {
  const t = Date.now() + M.offset;
  await updateDoc(ref('sesi', M.nim), { soalKe: (Number(d.index) || 0) + 1, qstart: Math.floor(t), aktif: serverTimestamp() }).catch(() => {});
  return { ok: true, qStart: t, index: d.index };
}

async function mhsLog(d) {
  const jenis = (Array.isArray(d.jenis) ? d.jenis : [d.jenis]).map(String);
  const dihitung = jenis.some(j => DIHITUNG.includes(j));
  if (dihitung) {
    M.pel++;
    await updateDoc(ref('sesi', M.nim), { pelanggaran: increment(1), aktif: serverTimestamp() });
  }
  const lRef = doc(collection(dbM, 'ujian', M.kode, 'log'));
  await setDoc(lRef, { nim: M.nim, nama: M.nama, waktu: serverTimestamp(), jenis, dihitung, total: M.pel,
    soal: Number(d.soal) || 0, detail: String(d.detail || '').slice(0, 500), foto: '' });
  if (d.foto) gas('foto', { kode: M.kode, nim: M.nim, jenis, logId: lRef.id, foto: d.foto }, 3).catch(() => {});
  const maks = (M.u && M.u.maks) || 3;
  return { ok: true, pelanggaran: M.pel, maks, dihitung, autoSubmit: dihitung && M.pel >= maks };
}

async function mhsSnap(d) {
  if (d.foto) await gas('foto', { kode: M.kode, nim: M.nim, jenis: 'snapshot', foto: d.foto }, 2);
  return { ok: true };
}

async function mhsSubmit(d) {
  const sRef = ref('sesi', M.nim);
  const upd = { status: 'SELESAI', selesai: serverTimestamp(), alasan: String(d.alasan || 'Dikumpulkan sendiri'), aktif: serverTimestamp() };
  const nowS = Date.now() + M.offset;
  if (d.jawaban && nowS <= M.deadline + 110000) upd.jawaban = d.jawaban;
  try { await updateDoc(sRef, upd); }
  catch (e) {
    if (!ditolak(e)) throw e;
    // Mungkin sudah dikumpulkan sebelumnya, atau jawaban ditolak karena lewat waktu → coba tanpa jawaban
    if (upd.jawaban) { delete upd.jawaban; try { await updateDoc(sRef, upd); } catch (e2) { if (!ditolak(e2)) throw e2; } }
    const x = await getDocFromServer(sRef).catch(() => null);
    if (!x || !x.exists() || x.data().status !== 'SELESAI') throw errS('Sesi tidak ditemukan atau dipakai di perangkat lain.', 'SESI');
  }
  if (!(M.u && M.u.tampilkanSkor)) return { ok: true, tampilkanSkor: false };
  try {
    const r = await gas('nilai', { kode: M.kode, nim: M.nim }, 5);
    return { ok: true, tampilkanSkor: !!r.tampilkanSkor, skor: r.skor, maks: r.maks, nilai: r.nilai };
  } catch (e) { return { ok: true, tampilkanSkor: false, nilaiTertunda: true }; }
}

/** Dengarkan kendali pengawas (tambah waktu, hentikan, pesan) dari dokumen ujian. Hanya berubah saat dosen bertindak. */
export function mhsDengar(cb) {
  if (M.dengar) M.dengar();
  if (!M.kode || !M.nim) return () => {};
  M.dengar = onSnapshot(doc(dbM, 'ujian', M.kode), x => {
    const k = (x.data() || {}).kontrol || {};
    const deadline = Number((k.tambah || {})[M.nim]) || 0;
    if (deadline > M.deadline) M.deadline = deadline;
    cb({ pesan: k.pesan || null, deadline, henti: Number((k.henti || {})[M.nim]) || 0 });
  }, () => {});
  return () => { if (M.dengar) { M.dengar(); M.dengar = null; } };
}

/** Pengganti api() Apps Script lama untuk halaman mahasiswa — bentuk jawaban sama. */
export async function mhsApi(action, data) {
  const f = { start: mhsStart, save: mhsSave, next: mhsNext, log: mhsLog, snap: mhsSnap, submit: mhsSubmit }[action];
  if (!f) throw errS('Aksi tidak dikenal: ' + action);
  try { return await f(data || {}); }
  catch (e) {
    if (e.server) throw e;
    if (ditolak(e)) throw errS('Akses ditolak server. Muat ulang halaman lalu masuk kembali.', 'SESI');
    throw e;   // jaringan / server sibuk → halaman akan mencoba lagi
  }
}

/* ============================ PANEL DOSEN ============================ */
const D = { user: null, live: null };
const isSuper = () => D.user && D.user.peran === 'superadmin';
const uRef = k => doc(db, 'ujian', k);
const angka = (x, lo, hi, d) => { const n = Number(x); return (x === '' || x === null || x === undefined || isNaN(n)) ? d : Math.min(hi, Math.max(lo, n)); };

/** Login dosen dengan akun Google; email harus terdaftar di daftar dosen. */
export async function dosenLogin(diam) {
  if (!diam) {
    // Jendela Google harus dibuka LANGSUNG dari klik (tanpa menunggu apa pun), kalau tidak diblokir browser.
    const prov = new A.GoogleAuthProvider();
    prov.setCustomParameters({ prompt: 'select_account' });
    try { await A.signInWithPopup(auth, prov); }
    catch (e) {
      if (/popup-blocked|operation-not-supported/.test(e.code || '')) {
        try { await A.signInWithRedirect(auth, prov); return null; }   // cadangan: pindah ke halaman login Google lalu kembali
        catch (e2) { throw errS('Browser memblokir jendela login Google. Klik ikon pop-up terblokir di ujung kolom alamat, pilih "Selalu izinkan" untuk yanisdev.github.io, lalu klik Masuk lagi.'); }
      }
      if (/popup-closed-by-user|cancelled-popup-request/.test(e.code || '')) throw errS('Login dibatalkan.');
      if (/network-request-failed/.test(e.code || '')) throw errS('Koneksi internet bermasalah. Coba lagi.');
      throw e;
    }
  } else {
    await A.getRedirectResult(auth).catch(() => null);  // kembali dari login Google (cara cadangan)
    await new Promise(r => { const off = A.onAuthStateChanged(auth, () => { off(); r(); }); });
  }
  const u = auth.currentUser;
  if (!u || u.isAnonymous || !u.email) { D.user = null; return null; }
  const em = u.email.toLowerCase();
  let d = null;
  try { const x = await getDoc(doc(db, 'dosen', em)); d = x.exists() ? x.data() : null; } catch (e) { d = null; }
  if (!d || !d.aktif) { await A.signOut(auth); D.user = null; throw errS('Email ' + em + ' belum terdaftar sebagai dosen SIGAP. Minta admin utama menambahkannya.'); }
  D.user = { username: em, nama: d.nama || u.displayName || em, peran: d.peran === 'superadmin' ? 'superadmin' : 'dosen', foto: u.photoURL || '' };
  return D.user;
}
export async function dosenKeluar() { tutupLive(); D.user = null; await A.signOut(auth).catch(() => {}); }

function uPublic(k, u) {
  return { kode: k, mk: u.mk || '', judul: u.judul || '', aktif: !!u.aktif, durasi: u.durasi, perSoal: u.perSoal || 0,
    bolehKembali: !!u.bolehKembali, maks: u.maks, acakSoal: !!u.acakSoal, acakOpsi: !!u.acakOpsi, ai: !!u.ai,
    tampilkanSkor: !!u.tampilkanSkor, wajibSeb: !!u.wajibSeb, masukUlang: !!u.masukUlang, buka: u.buka || null,
    tutup: u.tutup || null, snapshot: u.snapshot, lihatDetik: u.lihatDetik, peringatan: u.peringatan,
    jumlahSoal: u.jumlahSoal || 0, komposisi: u.komposisi || { mudah: 0, sedang: 0, sulit: 0 }, batasBawah: u.batasBawah || 25, batasSamping: u.batasSamping || 25, pemilik: u.pemilik, dibuat: u.dibuat || 0, nPeserta: u.nPeserta || 0, nSoal: u.nSoal || 0 };
}
async function semuaDok(...path) { return (await getDocs(collection(db, ...path))).docs; }
async function hapusSemua(docs) {
  for (let i = 0; i < docs.length; i += 400) {
    const b = writeBatch(db); docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit();
  }
}
async function hitung(k, status) {
  try { return (await getCountFromServer(query(collection(db, 'ujian', k, 'sesi'), where('status', '==', status)))).data().count; }
  catch (e) { return 0; }
}

/** Nilai satu sesi (sama dengan perhitungan di Apps Script). */
/** Nilai satu mahasiswa. PG dinilai otomatis; esai memakai nilai dari dosen (nilaiEsai). Hanya soal yang diterima mahasiswa yang dihitung. */
export function hitungNilai(soal, kunciDoc, jawaban, urutan, nilaiEsai) {
  const kunci = (kunciDoc && kunciDoc.kunci) || {}, bobot = (kunciDoc && kunciDoc.bobot) || {}, ne = nilaiEsai || {};
  const dapat = {}; (urutan || []).forEach(x => { dapat[String(x.id)] = 1; });
  const semua = !(urutan && urutan.length);
  let skor = 0, maks = 0, esai = 0, maksEsai = 0, belum = 0;
  const kolom = soal.map(q => {
    if (!semua && !dapat[q.id]) return '';
    const j = (jawaban || {})[q.id];
    if (q.tipe === 'PG') {
      const b = Number(bobot[q.id]) || 1; maks += b;
      if (!j) return '-';
      const benar = String(j).toUpperCase() === String(kunci[q.id] || '').toUpperCase();
      if (benar) skor += b;
      return j + (benar ? ' ✓' : ' ✗');
    }
    const be = Number(bobot[q.id]) || 0;
    if (be > 0) {
      maksEsai += be;
      const n = ne[q.id];
      if (n === undefined || n === null || n === '') { if (j) belum++; } else esai += Math.min(be, Math.max(0, Number(n) || 0));
    }
    return j ? String(j) : '-';
  });
  const tot = maks + maksEsai;
  return { skor, maks, nilai: maks ? Math.round(skor / maks * 10000) / 100 : 0, esai, maksEsai, belumDinilai: belum,
    nilaiAkhir: tot ? Math.round((skor + esai) / tot * 10000) / 100 : 0, kolom };
}

/* --- Kemiripan jawaban esai antar mahasiswa (tanpa AI): tumpang-tindih frasa 3 kata --- */
const KATA_UMUM = new Set(('yang dan di ke dari ini itu dengan untuk pada adalah karena sehingga akan dalam atau juga tidak ada oleh sebagai maka jika bahwa ' +
  'dapat bisa lebih sangat tersebut merupakan yaitu yakni serta agar maupun hal saat telah sudah masih secara antara bila kita kami saya ia mereka ' +
  'the of and to in is a an are be by for on with as that this it which').split(' '));
function kataJawaban(t) { return String(t || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean); }
/** daftar: [{ nim, nama, teks }]; abaikan: teks soal + rubrik (kata yang memang wajib muncul). Hasil: pasangan terurut dari yang paling mirip. */
export function kemiripan(daftar, abaikan = '', ambang = 0.5) {
  const buang = new Set(kataJawaban(abaikan));
  const siap = daftar.map(x => {
    const kata = kataJawaban(x.teks), isi = kata.filter(w => !KATA_UMUM.has(w) && !buang.has(w) && w.length > 1);
    const sh = new Set(); for (let i = 0; i + 2 < kata.length; i++) { const g = kata.slice(i, i + 3); if (g.some(w => !KATA_UMUM.has(w) && !buang.has(w))) sh.add(g.join(' ')); }
    return Object.assign({}, x, { sh, isi: new Set(isi), n: kata.length });
  }).filter(x => x.n >= 4);
  const hasil = [];
  for (let i = 0; i < siap.length; i++) for (let j = i + 1; j < siap.length; j++) {
    const a = siap[i], b = siap[j];
    let skor = 0, cara = '';
    if (a.sh.size >= 6 && b.sh.size >= 6) {
      let sama = 0; const [k1, k2] = a.sh.size < b.sh.size ? [a.sh, b.sh] : [b.sh, a.sh];
      k1.forEach(g => { if (k2.has(g)) sama++; });
      skor = sama / Math.min(a.sh.size, b.sh.size); cara = 'frasa';
    } else if (a.isi.size >= 3 && b.isi.size >= 3) {   // jawaban pendek: kesamaan kata isi
      let sama = 0; a.isi.forEach(w => { if (b.isi.has(w)) sama++; });
      skor = sama / (a.isi.size + b.isi.size - sama); cara = 'kata';
      if (skor < 0.85) skor = 0;
    }
    if (skor >= ambang) hasil.push({ a: { nim: a.nim, nama: a.nama, teks: a.teks }, b: { nim: b.nim, nama: b.nama, teks: b.teks }, skor: Math.round(skor * 100), cara });
  }
  return hasil.sort((x, y) => y.skor - x.skor);
}

/* --- Pantau langsung: satu pendengar Firestore per ujian (hemat kuota baca) --- */
function tutupLive() { if (D.live) { D.live.off.forEach(f => f()); D.live = null; } }
function bukaLive(k) {
  if (D.live && D.live.kode === k) return D.live;
  tutupLive();
  const L = D.live = { kode: k, sesi: new Map(), log: [], siap: 0, off: [], err: null };
  L.off.push(onSnapshot(collection(db, 'ujian', k, 'sesi'), s => {
    s.docChanges().forEach(c => { if (c.type === 'removed') L.sesi.delete(c.doc.id); else L.sesi.set(c.doc.id, c.doc.data()); });
    L.siap |= 1;
  }, e => { L.err = e; }));
  L.off.push(onSnapshot(query(collection(db, 'ujian', k, 'log'), F.orderBy('waktu', 'desc'), F.limit(150)), s => {
    L.log = s.docs.map(d => Object.assign({ id: d.id }, d.data())); L.siap |= 2;
  }, e => { L.err = e; }));
  return L;
}
async function tungguLive(L) { for (let i = 0; i < 60 && L.siap !== 3 && !L.err; i++) await sleep(150); if (L.err) throw L.err; }

const LABEL_LOG = {
  pindah_tab: 'Pindah tab / aplikasi diminimize', fokus_hilang: 'Jendela ujian kehilangan fokus', printscreen: 'Tombol PrintScreen ditekan',
  shortcut_screenshot: 'Shortcut screenshot (Win/Cmd + Shift)', keluar_fullscreen: 'Keluar dari layar penuh', split_screen: 'Split-screen / jendela diperkecil',
  kamera_mati: 'Kamera dimatikan / terputus', kamera_tertutup: 'Kamera tertutup / gelap', peserta_tidak_terlihat: 'Peserta tidak terlihat di kamera',
  orang_lain: 'Ada orang lain di depan kamera', hp_terdeteksi: 'HP terdeteksi di depan kamera',
  menunduk_menoleh: 'Berulang kali tidak melihat layar (menunduk/menoleh/melirik)', kamera_virtual: 'Kamera virtual terdeteksi', masuk_ulang: 'Masuk ulang',
  wajah_berbeda: 'Wajah berbeda dari awal ujian (perlu dicek dosen)'
};

const DA = {
  async a_me() { return { user: D.user, sheetUrl: '' }; },
  async a_folder() { return isSuper() ? await gas('akar', {}, 2, true) : { url: '' }; },

  async a_list() {
    const q = isSuper() ? collection(db, 'ujian') : query(collection(db, 'ujian'), where('pemilik', '==', D.user.username));
    const docs = (await getDocs(q)).docs;
    const ujian = await Promise.all(docs.map(async d => {
      const x = uPublic(d.id, d.data());
      [x.sedang, x.selesai] = await Promise.all([hitung(d.id, 'AKTIF'), hitung(d.id, 'SELESAI')]);
      return x;
    }));
    return { ujian: ujian.sort((a, b) => (b.dibuat || 0) - (a.dibuat || 0)) };
  },

  async a_get(p) {
    const k = p.kode;
    const [u, pes, so, ku] = await Promise.all([getDoc(uRef(k)), semuaDok('ujian', k, 'peserta'),
      getDoc(doc(db, 'ujian', k, 'paket', 'soal')), getDoc(doc(db, 'ujian', k, 'paket', 'kunci'))]);
    if (!u.exists()) throw errS('Ujian tidak ditemukan.');
    const kunci = (ku.data() || {}).kunci || {}, bobot = (ku.data() || {}).bobot || {}, rubrik = (ku.data() || {}).rubrik || {};
    const lbl = {}; ((u.data() || {}).daftar || []).forEach(x => { lbl[x.id] = x; });
    const soal = ((so.data() || {}).soal || []).map(q => {
      const o = {}; (q.opsi || []).forEach(x => { o[x.k] = x.t; });
      const L = lbl[q.id] || {};
      return { tipe: q.tipe, teks: q.teks, opsi: o, kunci: kunci[q.id] || '', bobot: q.tipe === 'PG' ? (bobot[q.id] || 1) : (bobot[q.id] ?? 0),
        rubrik: rubrik[q.id] || '', waktu: q.waktu || '', gambar: q.gambar || '', tingkat: L.t || '', topik: L.p || '' };
    });
    const peserta = pes.map(d => ({ nim: d.id, nama: d.data().nama || d.id })).sort((a, b) => a.nim.localeCompare(b.nim));
    return { ujian: uPublic(k, u.data()), peserta, soal };
  },

  async a_saveUjian(p) {
    const x = p.ujian || {};
    const k = String(x.kode || '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,20}$/.test(k)) throw errS('Kode/token harus 4–20 karakter: huruf, angka, atau tanda minus.');
    if (!String(x.mk || '').trim()) throw errS('Nama mata kuliah wajib diisi.');
    if (!String(x.judul || '').trim()) throw errS('Judul ujian wajib diisi.');
    const lama = await getDoc(uRef(k));
    if (p.baru && lama.exists()) throw errS('Kode/token ' + k + ' sudah dipakai ujian lain.');
    const isi = {
      kode: k, mk: String(x.mk).trim(), judul: String(x.judul).trim(), durasi: angka(x.durasi, 1, 600, 60),
      perSoal: angka(x.perSoal, 0, 3600, 0), bolehKembali: !!x.bolehKembali, maks: angka(x.maks, 1, 50, 3),
      acakSoal: !!x.acakSoal, acakOpsi: !!x.acakOpsi, ai: !!x.ai, tampilkanSkor: !!x.tampilkanSkor, wajibSeb: !!x.wajibSeb,
      masukUlang: !!x.masukUlang, buka: Number(x.buka) || 0, tutup: Number(x.tutup) || 0, snapshot: angka(x.snapshot, 20, 600, 90),
      lihatDetik: angka(x.lihatDetik, 0.5, 30, 3), peringatan: Math.round(angka(x.peringatan, 1, 20, 5)),
      jumlahSoal: Math.round(angka(x.jumlahSoal, 0, 1000, 0)),
      komposisi: { mudah: Math.round(angka((x.komposisi || {}).mudah, 0, 500, 0)), sedang: Math.round(angka((x.komposisi || {}).sedang, 0, 500, 0)), sulit: Math.round(angka((x.komposisi || {}).sulit, 0, 500, 0)) },
      batasBawah: angka(x.batasBawah, 5, 60, 25), batasSamping: angka(x.batasSamping, 8, 70, 25)
    };
    if (lama.exists()) await updateDoc(uRef(k), isi);
    else await setDoc(uRef(k), Object.assign(isi, { aktif: false, pemilik: D.user.username, dibuat: Date.now(), nPeserta: 0, nSoal: 0, daftar: [] }));
    return { ujian: uPublic(k, (await getDoc(uRef(k))).data()) };
  },

  async a_aktif(p) {
    const u = (await getDoc(uRef(p.kode))).data();
    if (p.aktif) {
      if (!u.nSoal) throw errS('Tambahkan soal dulu sebelum mengaktifkan ujian.');
      if (!u.nPeserta) throw errS('Tambahkan peserta dulu sebelum mengaktifkan ujian.');
    }
    await updateDoc(uRef(p.kode), { aktif: !!p.aktif });
    return { aktif: !!p.aktif };
  },

  async a_peserta(p) {
    const k = p.kode, seen = {};
    const baru = (p.peserta || []).map(x => {
      const nim = String(x.nim || '').trim(), nama = String(x.nama || '').trim();
      if (!nim) throw errS('Ada peserta tanpa NIM.');
      if (/[\/.#$\[\]]/.test(nim)) throw errS('NIM ' + nim + ' berisi karakter yang tidak diizinkan.');
      if (seen[nim]) throw errS('NIM ' + nim + ' tercantum dua kali.');
      seen[nim] = 1; return { nim, nama: nama || nim };
    });
    const lama = await semuaDok('ujian', k, 'peserta');
    await hapusSemua(lama.filter(d => !seen[d.id]));
    const ada = {}; lama.forEach(d => { ada[d.id] = d.data().nama; });
    const tulis = baru.filter(x => ada[x.nim] !== x.nama);
    for (let i = 0; i < tulis.length; i += 400) {
      const b = writeBatch(db); tulis.slice(i, i + 400).forEach(x => b.set(doc(db, 'ujian', k, 'peserta', x.nim), { nama: x.nama })); await b.commit();
    }
    await updateDoc(uRef(k), { nPeserta: baru.length });
    return { jumlah: baru.length };
  },

  async a_soal(p) {
    const k = p.kode, pub = [], kunci = {}, bobot = {}, rubrik = {}, daftar = [];
    (p.soal || []).forEach((q, i) => {
      const tipe = q.tipe === 'ESAI' ? 'ESAI' : 'PG', teks = String(q.teks || '').trim(), id = String(i + 1);
      if (!teks) throw errS('Soal nomor ' + (i + 1) + ' belum ada pertanyaannya.');
      const o = q.opsi || {};
      const opsi = tipe === 'PG' ? ['A', 'B', 'C', 'D', 'E'].map(x => ({ k: x, t: String(o[x] || '').trim() })).filter(x => x.t) : [];
      const kc = tipe === 'PG' ? String(q.kunci || '').trim().toUpperCase() : '';
      if (tipe === 'PG') {
        if (opsi.length < 2) throw errS('Soal nomor ' + (i + 1) + ' perlu minimal 2 pilihan jawaban.');
        if (!opsi.some(x => x.k === kc)) throw errS('Kunci jawaban soal nomor ' + (i + 1) + ' belum dipilih atau pilihannya kosong.');
        kunci[id] = kc; bobot[id] = Number(q.bobot) || 1;
      } else {
        bobot[id] = Math.max(0, Number(q.bobot) || 0);
        if (String(q.rubrik || '').trim()) rubrik[id] = String(q.rubrik).trim().slice(0, 4000);
      }
      pub.push({ id, no: i + 1, tipe, teks, opsi, waktu: Number(q.waktu) || 0, gambar: String(q.gambar || '').trim() });
      const tk = ['mudah', 'sedang', 'sulit'].includes(String(q.tingkat || '').toLowerCase()) ? String(q.tingkat).toLowerCase() : '';
      daftar.push({ id, o: opsi.map(x => x.k), t: tk, p: String(q.topik || '').trim().slice(0, 80) });
    });
    const b = writeBatch(db);
    b.set(doc(db, 'ujian', k, 'paket', 'soal'), { soal: pub });
    b.set(doc(db, 'ujian', k, 'paket', 'kunci'), { kunci, bobot, rubrik });
    b.update(uRef(k), { daftar, nSoal: pub.length });
    await b.commit();
    return { jumlah: pub.length };
  },

  async a_pantau(p) {
    const L = bukaLive(p.kode);
    await tungguLive(L);
    const u = (await getDoc(uRef(p.kode))).data() || {};
    const sesi = [...L.sesi.values()].map(s => ({ nim: s.nim, nama: s.nama, status: s.status, perangkat: s.perangkat,
      mulai: ms(s.mulai), soalKe: s.soalKe || 1, pelanggaran: s.pelanggaran || 0, aktif: ms(s.aktif), selesai: ms(s.selesai),
      deadline: s.deadline || 0, alasan: s.alasan || '' }));
    const log = L.log.map(l => ({ id: l.id, waktu: ms(l.waktu), nim: l.nim, nama: l.nama,
      ket: (l.jenis || []).map(j => LABEL_LOG[j] || j).join(', ') + (l.detail ? ' — ' + l.detail : ''), dihitung: !!l.dihitung, foto: l.foto || '' }));
    const kom = u.komposisi || {}, nKom = (kom.mudah || 0) + (kom.sedang || 0) + (kom.sulit || 0);
    return { sesi, log, nPeserta: u.nPeserta || 0, nSoal: nKom > 0 ? Math.min(nKom, u.nSoal || 0) : u.jumlahSoal > 0 ? Math.min(u.jumlahSoal, u.nSoal || 0) : (u.nSoal || 0) };
  },

  async a_reset(p) {
    const k = p.kode, nim = String(p.nim);
    const ak = (await getDocs(query(collection(db, 'ujian', k, 'akses'), where('nim', '==', nim)))).docs;
    await hapusSemua(ak);
    await deleteDoc(doc(db, 'ujian', k, 'sesi', nim));
    await updateDoc(uRef(k), { ['kontrol.tambah.' + nim]: deleteField(), ['kontrol.henti.' + nim]: deleteField() }).catch(() => {});
    return {};
  },

  /* ---------- Duplikat ujian ---------- */
  async a_duplikat(p) {
    const k = p.kode;
    const [uS, so, ku] = await Promise.all([getDoc(uRef(k)), getDoc(doc(db, 'ujian', k, 'paket', 'soal')), getDoc(doc(db, 'ujian', k, 'paket', 'kunci'))]);
    if (!uS.exists()) throw errS('Ujian tidak ditemukan.');
    const u = uS.data();
    let baru = '';
    for (let i = 0; i < 8 && !baru; i++) {
      const c = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
      if (!(await getDoc(uRef(c))).exists()) baru = c;
    }
    if (!baru) throw errS('Gagal membuat token baru. Coba lagi.');
    const soal = ((so.data() || {}).soal || []).map(q => Object.assign({}, q));
    // gambar soal disalin ke folder Drive ujian baru agar tidak ikut terhapus bila ujian lama dihapus
    const ids = [...new Set(soal.map(q => (String(q.gambar || '').match(/lh3\.googleusercontent\.com\/d\/([\w-]+)/) || [])[1]).filter(Boolean))];
    let gambarGagal = 0;
    const isi = Object.assign({}, u, { kode: baru, judul: String(u.judul || '') + ' (salinan)', aktif: false, pemilik: D.user.username, dibuat: Date.now(), nPeserta: 0 });
    delete isi.kontrol;
    await setDoc(uRef(baru), isi);
    if (ids.length) {
      try {
        const r = await gas('salinGambar', { dari: k, ke: baru, ids }, 2, true, 120000);
        soal.forEach(q => { const m = String(q.gambar || '').match(/\/d\/([\w-]+)/); if (m && r.peta && r.peta[m[1]]) q.gambar = 'https://lh3.googleusercontent.com/d/' + r.peta[m[1]]; });
        gambarGagal = ids.length - Object.keys(r.peta || {}).length;
      } catch (e) { gambarGagal = ids.length; }
    }
    const b = writeBatch(db);
    b.set(doc(db, 'ujian', baru, 'paket', 'soal'), { soal });
    b.set(doc(db, 'ujian', baru, 'paket', 'kunci'), ku.data() || { kunci: {}, bobot: {} });
    await b.commit();
    let nP = 0;
    if (p.salinPeserta) {
      const pes = await semuaDok('ujian', k, 'peserta');
      for (let i = 0; i < pes.length; i += 400) {
        const bb = writeBatch(db); pes.slice(i, i + 400).forEach(d => bb.set(doc(db, 'ujian', baru, 'peserta', d.id), d.data())); await bb.commit();
      }
      nP = pes.length;
      await updateDoc(uRef(baru), { nPeserta: nP });
    }
    return { kode: baru, nSoal: soal.length, nPeserta: nP, gambarGagal };
  },

  /* ---------- Penilaian esai ---------- */
  async a_esai(p) {
    const k = p.kode;
    const [so, ku, ss] = await Promise.all([getDoc(doc(db, 'ujian', k, 'paket', 'soal')), getDoc(doc(db, 'ujian', k, 'paket', 'kunci')),
      (D.live && D.live.kode === k && D.live.siap & 1) ? Promise.resolve(null) : getDocs(collection(db, 'ujian', k, 'sesi'))]);
    const kd = ku.data() || {}, bobot = kd.bobot || {}, rubrik = kd.rubrik || {};
    const soal = ((so.data() || {}).soal || []).filter(q => q.tipe === 'ESAI')
      .map(q => ({ id: q.id, no: q.no, teks: q.teks, bobot: Number(bobot[q.id]) || 0, rubrik: rubrik[q.id] || '' }));
    const daftar = ss ? ss.docs.map(d => d.data()) : [...D.live.sesi.values()];
    const sesi = daftar.sort((a, b) => String(a.nim).localeCompare(String(b.nim))).map(s => ({ nim: s.nim, nama: s.nama, status: s.status,
      dapat: (s.urutan || []).map(x => String(x.id)), jawaban: s.jawaban || {}, nilaiEsai: s.nilaiEsai || {}, usulanAI: s.usulanAI || {} }));
    return { soal, sesi };
  },
  async a_simpanEsai(p) {
    const k = p.kode, qid = String(p.qid), nilai = p.nilai || {};
    const nims = Object.keys(nilai);
    for (let i = 0; i < nims.length; i += 400) {
      const b = writeBatch(db);
      nims.slice(i, i + 400).forEach(nim => {
        const v = nilai[nim];
        b.update(doc(db, 'ujian', k, 'sesi', nim), new F.FieldPath('nilaiEsai', qid), (v === null || v === '') ? deleteField() : Number(v));
      });
      await b.commit();
    }
    return { jumlah: nims.length };
  },
  async a_gambar(p) { return await gas('gambar', { kode: p.kode, nama: p.nama || 'gambar', data: p.data }, 2, true, 90000); },
  async a_laporan(p) { return await gas('laporan', { kode: p.kode, nim: String(p.nim) }, 1, true, 180000); },
  async a_nilaiAI(p) { return await gas('nilaiAI', { kode: p.kode, qid: String(p.qid), nims: p.nims || [] }, 1, true, 150000); },

  /* ---------- Kendali pengawas saat ujian berlangsung ---------- */
  async a_tambahWaktu(p) {
    const k = p.kode, nim = String(p.nim), menit = angka(p.menit, 1, 240, 10);
    const sRef = doc(db, 'ujian', k, 'sesi', nim), s = (await getDoc(sRef)).data();
    if (!s) throw errS('Sesi tidak ditemukan.');
    if (s.status !== 'AKTIF') throw errS(s.nama + ' sudah selesai ujian.');
    const baru = Math.max(s.deadline || 0, Date.now()) + menit * 60000;
    await updateDoc(sRef, { deadline: Math.floor(baru) });
    await updateDoc(uRef(k), { ['kontrol.tambah.' + nim]: Math.floor(baru) });
    return { deadline: Math.floor(baru) };
  },
  async a_henti(p) {
    const k = p.kode, nim = String(p.nim);
    const sRef = doc(db, 'ujian', k, 'sesi', nim);
    await updateDoc(uRef(k), { ['kontrol.henti.' + nim]: Date.now() });   // halaman mahasiswa menyimpan jawaban terakhir lalu mengumpulkan sendiri
    for (let i = 0; i < 8; i++) { await sleep(1000); const s = (await getDoc(sRef)).data(); if (!s || s.status !== 'AKTIF') return { sendiri: true }; }
    await updateDoc(sRef, { status: 'SELESAI', selesai: serverTimestamp(), alasan: 'Dihentikan pengawas', aktif: serverTimestamp() });   // peserta tidak menanggapi (offline)
    return { sendiri: false };
  },
  async a_pesan(p) {
    const teks = String(p.teks || '').trim().slice(0, 500);
    if (!teks) throw errS('Tulis pesannya dulu.');
    await updateDoc(uRef(p.kode), { 'kontrol.pesan': { teks, t: Date.now() } });
    return {};
  },

  async a_hasil(p) {
    const k = p.kode;
    const [so, ku, ss] = await Promise.all([getDoc(doc(db, 'ujian', k, 'paket', 'soal')), getDoc(doc(db, 'ujian', k, 'paket', 'kunci')),
      (D.live && D.live.kode === k && D.live.siap & 1) ? Promise.resolve(null) : getDocs(collection(db, 'ujian', k, 'sesi'))]);
    const soal = (so.data() || {}).soal || [], kunci = ku.data() || {};
    const daftar = ss ? ss.docs.map(d => d.data()) : [...D.live.sesi.values()];
    const header = ['Waktu Kirim', 'NIM', 'Nama', 'Perangkat', 'Mulai', 'Selesai', 'Durasi (menit)', 'Cara Selesai',
      'Jumlah Pelanggaran', 'Skor PG', 'Maks PG', 'Nilai PG (0-100)', 'Skor Esai', 'Maks Esai', 'Nilai Akhir (0-100)', 'Esai belum dinilai', 'Kemiripan esai']
      .concat(soal.map(q => 'S' + q.no + (q.tipe === 'PG' ? ' (kunci ' + ((kunci.kunci || {})[q.id] || '') + ')' : ' (Esai)')));
    const t = v => v ? new Date(v).toLocaleString('id-ID') : '';
    // kemiripan esai tertinggi per mahasiswa (semua soal esai)
    const mirip = {};
    const selesai = daftar.filter(s => s.status === 'SELESAI');
    soal.filter(q => q.tipe === 'ESAI').forEach(q => {
      kemiripan(selesai.filter(s => s.jawaban && s.jawaban[q.id]).map(s => ({ nim: s.nim, nama: s.nama, teks: s.jawaban[q.id] })), q.teks + ' ' + ((kunci.rubrik || {})[q.id] || ''))
        .forEach(p => [[p.a, p.b], [p.b, p.a]].forEach(([x, y]) => { if (!mirip[x.nim] || mirip[x.nim].skor < p.skor) mirip[x.nim] = { skor: p.skor, dg: y.nim, no: q.no }; }));
    });
    const rows = daftar.filter(s => s.status === 'SELESAI').sort((a, b) => String(a.nim).localeCompare(String(b.nim))).map(s => {
      const r = hitungNilai(soal, kunci, s.jawaban, s.urutan, s.nilaiEsai), m = ms(s.mulai), sl = ms(s.selesai);
      return [t(sl), s.nim, s.nama, s.perangkat || '', t(m), t(sl), (m && sl) ? Math.round((sl - m) / 6000) / 10 : '',
        s.alasan || 'Dikumpulkan', s.pelanggaran || 0, r.skor, r.maks, r.nilai, r.esai, r.maksEsai, r.nilaiAkhir, r.belumDinilai,
        mirip[s.nim] ? mirip[s.nim].skor + '% dengan ' + mirip[s.nim].dg + ' (soal ' + mirip[s.nim].no + ')' : ''].concat(r.kolom);
    });
    return { header, rows, url: '' };
  },

  async a_hapusHasil(p) {
    const k = p.kode, semua = p.semua === true, nim = String(p.nim || '').trim();
    if (!semua && !nim) throw errS('NIM belum dipilih.');
    const ses = semua ? await semuaDok('ujian', k, 'sesi') : [await getDoc(doc(db, 'ujian', k, 'sesi', nim))].filter(d => d.exists());
    const ak = semua ? await semuaDok('ujian', k, 'akses') : (await getDocs(query(collection(db, 'ujian', k, 'akses'), where('nim', '==', nim)))).docs;
    await hapusSemua(ak); await hapusSemua(ses);
    if (!semua && !ses.length) throw errS('Hasil atau sesi NIM ' + nim + ' tidak ditemukan.');
    return { hasil: ses.length, sesi: ses.length };
  },

  async a_hapus(p) {
    const k = p.kode;
    // Folder ujian di Google Drive (Sheet hasil + semua foto) dibuang ke Sampah Drive dulu, selagi data ujian masih ada untuk cek pemilik.
    let drive = true;
    try { await gas('hapus', { kode: k }, 2, true); } catch (e) { if (/akses|login|tidak terdaftar/i.test(e.message)) throw e; drive = false; }
    tutupLive();
    await Promise.all(['akses', 'sesi', 'log', 'peserta', 'paket'].map(async sub => hapusSemua(await semuaDok('ujian', k, sub))));
    await deleteDoc(uRef(k));
    return { drive };
  },

  async a_ekspor(p) { return await gas('ekspor', { kode: p.kode }, 3, true); },

  async a_dosenList() {
    if (!isSuper()) throw errS('Hanya admin utama yang bisa mengelola dosen.');
    const docs = await semuaDok('dosen');
    return { dosen: docs.map(d => ({ username: d.id, nama: d.data().nama || '', peran: d.data().peran || 'dosen', aktif: !!d.data().aktif }))
      .sort((a, b) => a.nama.localeCompare(b.nama)) };
  },

  async a_dosenSave(p) {
    if (!isSuper()) throw errS('Hanya admin utama yang bisa mengelola dosen.');
    const x = p.dosen || {};
    const em = String(x.username || '').trim().toLowerCase();
    if (!/^[^@\s\/]+@[^@\s\/]+\.[^@\s\/]+$/.test(em)) throw errS('Isi email Google dosen (contoh: nama@gmail.com atau nama@usk.ac.id).');
    if (!String(x.nama || '').trim()) throw errS('Nama dosen wajib diisi.');
    const peran = x.peran === 'superadmin' ? 'superadmin' : 'dosen';
    if (em === D.user.username && (peran !== 'superadmin' || !x.aktif)) throw errS('Akun Anda sendiri tidak bisa diturunkan atau dinonaktifkan.');
    await setDoc(doc(db, 'dosen', em), { nama: String(x.nama).trim(), peran, aktif: !!x.aktif, diubah: Date.now() }, { merge: true });
    return DA.a_dosenList();
  },

  async a_password() { throw errS('Login memakai akun Google, jadi tidak ada password SIGAP yang perlu diganti.'); }
};

/** Pengganti api() Apps Script lama untuk Panel Dosen — bentuk jawaban sama. */
export async function dosenApi(action, data) {
  const u = auth.currentUser;
  if (!D.user || !u || u.isAnonymous || (u.email || '').toLowerCase() !== D.user.username) { D.user = null; throw errS('SESI_HABIS'); }
  const f = DA[action];
  if (!f) throw errS('Aksi tidak dikenal: ' + action);
  try { return Object.assign({ ok: true }, await f(data || {})); }
  catch (e) {
    if (e.server) throw e;
    if (ditolak(e)) throw errS('Akses ditolak. Pastikan Anda pemilik ujian ini atau admin utama.');
    throw errS('Gagal terhubung ke server: ' + (e.message || e));
  }
}
