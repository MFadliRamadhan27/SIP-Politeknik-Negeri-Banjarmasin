// ==========================================================================
// --- KONFIGURASI UTAMA & BASE URL API (PRESENSI) ---
// ==========================================================================
// BASE_URL diambil dari config.js (global), yang dimuat SEBELUM file ini di
// presensi.html. JANGAN deklarasikan ulang di sini — config.js sudah
// mendeklarasikan `const BASE_URL`, dan me-redeklarasi const di scope global
// yang sama akan melempar "SyntaxError: Identifier 'BASE_URL' has already been
// declared" sehingga SELURUH presensi.js gagal di-parse (tabel stuck di loading).
// Jika butuh mengganti backend, ubah di config.js.

let currentTab = "mahasiswa"; // Tab default: presensi mahasiswa / dosen
let searchQuery = "";
let currentSort = "waktu_desc"; // Default sorting berdasarkan waktu terbaru
let dataPresensiMahasiswa = [];
let dataPresensiDosen = [];
let activeClassesData = [];
let dataSiswaKelasAktif = [];
let infoKelasAktif = {};
let searchQueryKelas = "";
let currentFilterTahun = ""; // Default: tampilkan semua tahun (hindari filter kosong)
let currentFilterProdi = "";
let currentFilterSemester = "";

document.addEventListener("DOMContentLoaded", () => {
  const token =
    localStorage.getItem("token") || localStorage.getItem("auth_token");

  // Proteksi Keamanan Halaman Sesi
  if (!token) {
    alert(
      "Sesi Anda habis atau Anda belum login. Silakan masuk terlebih dahulu.",
    );
    window.location.href = "../../../loginbaru/baru.html";
    return;
  }

  // Inisialisasi Fitur Utama
  initUserData();
  fetchActiveClasses(token);
  initFilterAndSearchEvents();
  // Sidebar/Topbar initialization is handled by initUserData
});

// 1. Sinkronisasi Data Profil di Topbar Header
function initUserData() {
  const localName = localStorage.getItem("name") || "Nabila Aulia";
  const topbarName = document.getElementById("topbar-user-name");
  const topbarAvatar = document.getElementById("topbar-avatar");

  if (topbarName) topbarName.textContent = localName;
  if (topbarAvatar && localName) {
    const initials = localName
      .split(" ")
      .map((n) => n[0])
      .join("")
      .substring(0, 2)
      .toUpperCase();
    topbarAvatar.textContent = initials;
  }
}

/**
 * Normalisasi response API menjadi array.
 * Beberapa endpoint mengembalikan array langsung ([]),
 * sebagian lagi membungkusnya dalam objek ({ data: [...] } atau { kelas: [...] }).
 * Tanpa normalisasi ini, pemanggilan .forEach() akan melempar TypeError
 * dan tabel akan tertahan di layar "Memuat..." selamanya.
 */
function normalizeToArray(json) {
  if (Array.isArray(json)) return json;
  if (json && Array.isArray(json.data)) return json.data;
  if (json && Array.isArray(json.kelas)) return json.kelas;
  if (json && Array.isArray(json.jadwal)) return json.jadwal;
  return [];
}

// 2. Tarik Data Kelas Aktif dari API
async function fetchActiveClasses(token) {
  const tbody = document.getElementById("table-body");
  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #94a3b8; padding: 40px;">Memuat data kelas aktif...</td></tr>`;

  // Urutan endpoint:
  // 1) /api/akademik/kelas  → Admin Akademik (role 2) PUNYA akses (#7 ✅)
  // 2) /api/akademik/jadwal → hanya Super Admin / Admin Pegawai / Dosen (#38)
  //    dipakai sebagai fallback bila kelas kosong (mis. deployment lain).
  const endpoints = [
    `${BASE_URL}/api/akademik/kelas`,
    `${BASE_URL}/api/akademik/jadwal`,
  ];

  let activeClasses = null;
  let lastError = null;

  for (const url of endpoints) {
    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      });

      if (response.status === 401) {
        alert("Sesi Anda telah berakhir. Silakan login kembali.");
        localStorage.clear();
        window.location.href = "../../../loginbaru/baru.html";
        return;
      }

      if (!response.ok) {
        // Coba endpoint berikutnya (mis. 403 dari jadwal untuk role 2)
        console.warn(`Endpoint ${url} mengembalikan status ${response.status}, mencoba fallback...`);
        continue;
      }

      const json = await response.json();
      const arr = normalizeToArray(json);
      if (arr.length > 0) {
        activeClasses = arr;
        break;
      }
      // Endpoint ok tapi kosong → simpan sebagai kandidat terakhir
      if (activeClasses === null) activeClasses = [];
    } catch (err) {
      lastError = err;
      console.warn(`Gagal fetch ${url}:`, err);
      continue;
    }
  }

  if (activeClasses === null) {
    console.error("Semua endpoint gagal memuat kelas aktif:", lastError);
    activeClassesData = [];
    tbody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align: center; color: #ef4444; padding: 40px; font-weight: 500;">
          ❌ Terjadi kesalahan saat memuat data kelas aktif dari VPS Poliban. Silakan periksa koneksi atau sesi token Anda.
        </td>
      </tr>`;
    return;
  }

  activeClassesData = activeClasses;
  console.log("Data kelas aktif yang diterima:", activeClassesData);

  // Endpoint /api/akademik/kelas tidak menyertakan field
  // `mata_kuliah_nama`, `dosen_pengajar`, dan progress pertemuan.
  // Tarik detail per kelas secara paralel agar tabel utama tidak
  // menampilkan "-" untuk nama matkul & dosen.
  await enrichActiveClassesWithDetail(token);

  populateTahunOptions();
  populateSemesterOptions();
  populateProdiOptions();
  renderActiveClassesTable();
}

/**
 * Mengambil detail per kelas dari /api/akademik/kelas/{id} secara paralel,
 * lalu menggabungkan field `dosen_pengajar` (beserta mata_kuliah) dan
 * `pertemuan_saat_ini` ke activeClassesData. Tabel dirender ulang setelah
 * semua data terkumpul agar tidak flicker.
 */
async function enrichActiveClassesWithDetail(token) {
  if (!Array.isArray(activeClassesData) || activeClassesData.length === 0) {
    return;
  }

  const detailPromises = activeClassesData.map(async (item) => {
    if (!item || !item.id) return;
    try {
      const res = await fetch(
        `${BASE_URL}/api/akademik/kelas/${item.id}`,
        {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        }
      );
      if (!res.ok) return;
      const detail = await res.json();
      // Response shape: { kelas, mahasiswa, dosen_pengajar }
      if (Array.isArray(detail?.dosen_pengajar) && detail.dosen_pengajar.length > 0) {
        item.dosen_pengajar = detail.dosen_pengajar;
        const first = detail.dosen_pengajar[0];
        if (first?.mata_kuliah?.nama_mk && !item.mata_kuliah_nama) {
          item.mata_kuliah_nama = first.mata_kuliah.nama_mk;
        }
        if (typeof first?.mata_kuliah?.sks === "number") {
          item.sks = first.mata_kuliah.sks;
        }
      }
      // Sinkronkan field kelas jika ada
      if (detail?.kelas) {
        if (detail.kelas.nama_kelas && !item.nama_kelas) {
          item.nama_kelas = detail.kelas.nama_kelas;
        }
        if (detail.kelas.jumlah_mahasiswa !== undefined) {
          item.jumlah_mahasiswa = detail.kelas.jumlah_mahasiswa;
        }
      }
    } catch (err) {
      console.warn(`Gagal memuat detail kelas ${item.id}:`, err);
    }
  });

  await Promise.allSettled(detailPromises);
}

function renderActiveClassesTable() {
  const tableBody = document.getElementById("table-body");
  const paginationInfo = document.getElementById("pagination-info");

  if (!tableBody) return;

  tableBody.innerHTML = "";

  let filteredClasses = activeClassesData.filter((item) => {
    // Extract values with proper fallbacks for API response structure
    const namaMatkul = item.mata_kuliah_nama || item.nama_kelas || "-";
    const namaProdi = item.prodi?.nama_prodi || "-";
    const namaDosen = item.dosen_pengajar?.[0]?.dosen?.name || "-";
    const nipDosen = item.dosen_pengajar?.[0]?.dosen?.nomor_identitas || "-";

    const matchesSearch =
      (namaMatkul || "")
        .toLowerCase()
        .includes(searchQueryKelas.toLowerCase()) ||
      (item.kode_kelas || "")
        .toLowerCase()
        .includes(searchQueryKelas.toLowerCase());
    const matchesProdi =
      currentFilterProdi === "" || String(item.prodi_id || item.prodi?.id) === String(currentFilterProdi);
    // Use same semester extraction logic as populateSemesterOptions
    const semesterValue = _getSemesterValue(item);
    const matchesSemester =
      currentFilterSemester === "" || String(semesterValue) === currentFilterSemester;
    const matchesTahun =
      currentFilterTahun === "" ||
      String(item.tahun_akademik_id) === currentFilterTahun;

    return matchesSearch && matchesProdi && matchesSemester && matchesTahun;
  });

  // Sort by mata kuliah name or kelas kode
  filteredClasses.sort((a, b) => {
    const namaMatkulA = a.mata_kuliah_nama || a.nama_kelas || "";
    const namaMatkulB = b.mata_kuliah_nama || b.nama_kelas || "";
    return namaMatkulA.localeCompare(namaMatkulB);
  });

  if (filteredClasses.length === 0) {
    tableBody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #94a3b8; padding: 24px;">Tidak ada kelas aktif yang ditemukan.</td></tr>`;
    if (paginationInfo)
      paginationInfo.textContent = `Menampilkan 0 dari ${activeClassesData.length} kelas aktif`;
    return;
  }

  filteredClasses.forEach((item) => {
    // Extract data with proper fallbacks
    const namaMatkul = item.mata_kuliah_nama || item.nama_kelas || "-";
    const sks = item.dosen_pengajar?.[0]?.mata_kuliah?.sks || 0;
    const namaProdi = item.prodi?.nama_prodi || "-";
    const namaDosen = item.dosen_pengajar?.[0]?.dosen?.name || "-";
    const nipDosen = item.dosen_pengajar?.[0]?.dosen?.nomor_identitas || "-";

    // For progress, we need to get this from somewhere - let's check if it's in the data or use default
    // Based on API documentation, this data might not be directly available, so we'll use placeholders
    const pertemuanSaatIni = item.pertemuan_saat_ini || 0; // This might need to come from a different endpoint
    const totalPertemuan = item.total_pertemuan || 16; // Default to 16 pertemuan
    const progressPercentage = (pertemuanSaatIni / totalPertemuan) * 100 || 0;
    const progressBarClass =
      progressPercentage < 25
        ? "bar-red"
        : progressPercentage < 50
          ? "bar-orange"
          : "bar-green";

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>
        <div class="matkul-cell">
          <div class="icon-wrapper blue-bg">
            <i class="fa-solid fa-book-bookmark text-blue"></i>
          </div>
          <div class="matkul-info">
            <span class="matkul-name">${namaMatkul}</span>
            <span class="matkul-sub">${sks} SKS</span>
          </div>
        </div>
      </td>
      <td>
        <div class="text-main">${item.kode_kelas || "-"}</div>
        <div class="text-sub">${namaProdi}</div>
      </td>
      <td>
        <div class="dosen-cell">
          <div class="avatar-mini blue-avatar">
            ${((namaDosen || "D").split(" ").map((n) => n[0]).join("").substring(0, 2).toUpperCase()) || "-"}
          </div>
          <div class="dosen-info">
            <span class="dosen-name">${namaDosen}</span>
            <span class="dosen-sub">NIP. ${nipDosen}</span>
          </div>
        </div>
      </td>
      <td>
        <div class="progress-cell">
          <div class="progress-text">
            <span class="current-p">${pertemuanSaatIni}</span> / ${totalPertemuan} Pertemuan
          </div>
          <div class="progress-bar-container">
            <div class="progress-bar ${progressBarClass}" style="width: ${progressPercentage}%;"></div>
          </div>
        </div>
      </td>
      <td>
        <div class="action-cell">
          <button class="btn-isi-absen" onclick="isiAbsenKelas('${item.id}')">Isi Absen</button>
          <button class="btn-detail" onclick="bukaRekapMatrixKelas('${item.kode_kelas}', '${namaMatkul}', '${namaDosen}', '${item.id}')">
            <i class="fa-solid fa-table-cells-large"></i> Detail
          </button>
        </div>
      </td>
    `;
    tableBody.appendChild(tr);
  });

  if (paginationInfo)
    paginationInfo.textContent = `Menampilkan ${filteredClasses.length} dari ${activeClassesData.length} kelas aktif di semester ini`;
}

function initFilterAndSearchEvents() {
  const searchInput = document.getElementById("search-input");
  const selectSemester = document.getElementById("select-semester");

  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      searchQueryKelas = e.target.value;
      renderActiveClassesTable();
    });
  }
  if (selectSemester) {
    selectSemester.addEventListener("change", (e) => {
      currentFilterSemester = e.target.value;
      renderActiveClassesTable();
    });
  }
}

/**
 * Mengisi dropdown Tahun Akademik secara dinamis dari activeClassesData.
 * Dropdown awalnya hardcode 20262/20261/20252 di HTML — jika tidak ada
 * data yang cocok, tabel akan tampak kosong. Kita rebuild menu dari data API
 * agar label dan nilai filter sinkron dengan response server.
 */
function populateTahunOptions() {
  const menu = document.getElementById("dropdown-menu-list-tahun");
  if (!menu) return;

  const tahunMap = new Map();
  activeClassesData.forEach((item) => {
    // id numerik (20252) + label dari relasi tahun_akademik ("2025 genap")
    const id = item.tahun_akademik_id;
    const label = item.tahun_akademik?.tahun_akademik || String(id);
    if (id !== undefined && id !== null) {
      if (!tahunMap.has(id)) tahunMap.set(id, label);
    }
  });

  // Urutkan id menurun (tahun terbaru di atas)
  const entries = [...tahunMap.entries()].sort((a, b) => b[0] - a[0]);

  if (entries.length === 0) return; // biarkan default "Semua" (filter kosong)

  // Tentukan nilai filter aktif: jika filter kosong atau tidak ada di data,
  // pilih tahun teratas (terbaru) agar tabel tidak kosong.
  if (!currentFilterTahun || !tahunMap.has(Number(currentFilterTahun))) {
    currentFilterTahun = String(entries[0][0]);
    const selTxt = document.getElementById("selected-text-tahun");
    if (selTxt) selTxt.textContent = `Tahun : ${entries[0][1]}`;
  }

  const optsHtml = entries
    .map(([id, label], idx) => {
      const isActive = String(id) === currentFilterTahun ? " active" : "";
      const check = String(id) === currentFilterTahun
        ? '<i class="fa-solid fa-check check-icon"></i>'
        : '<i class="fa-solid fa-check check-icon" style="display:none"></i>';
      const badge = idx === 0
        ? '<span class="badge-aktif-status">AKTIF</span>' + check
        : check;
      // Pass the numeric id (tahun_akademik_id) as the value so pilihTahun
      // filter matches item.tahun_akademik_id exactly.
      return `<div class="dropdown-item${isActive}" data-tahun-id="${id}" onclick="pilihTahun('${id}', this)"><span>${label}</span>${badge}</div>`;
    })
    .join("");

  menu.innerHTML = optsHtml;
}

/**
 * Mengisi opsi <select id="select-semester"> dari data semester unik
 * yang ada di activeClassesData.
 *
 * Semester diambil dari digit terakhir tahun_akademik_id:
 * - 20261 (ganjil) → digit terakhir = 1
 * - 20262 (genap)  → digit terakhir = 2
 */
function populateSemesterOptions() {
  const sel = document.getElementById("select-semester");
  if (!sel) return;

  const getSemester = (item) => {
    // Coba dari item.semester langsung
    if (item.semester !== undefined && item.semester !== null) {
      const raw = item.semester;
      if (typeof raw === "number") return raw;
      if (typeof raw === "string") {
        const num = parseInt(raw, 10);
        return isNaN(num) ? null : num;
      }
    }

    // Fallback: ambil digit terakhir dari tahun_akademik_id
    // Format: 20261 (ganjil, semester 1) atau 20262 (genap, semester 2)
    if (item.tahun_akademik_id) {
      return parseInt(item.tahun_akademik_id.toString().slice(-1), 10);
    }

    return null;
  };

  const semesters = [
    ...new Set(activeClassesData.map(getSemester).filter((v) => v !== null && v !== undefined && v > 0)),
  ].sort((a, b) => a - b);

  sel.innerHTML =
    '<option value="">Semua Semester</option>' +
    semesters
      .map((s) => `<option value="${s}">Semester ${s}</option>`)
      .join("");

  // Reset filter agar tidak menyeleksi semester yang tidak ada di data
  if (semesters.length === 0 || !semesters.includes(Number(currentFilterSemester))) {
    currentFilterSemester = "";
  }
}

/**
 * Memperbarui logika filter semester di renderActiveClassesTable
 * agar konsisten dengan populateSemesterOptions.
 */
function _getSemesterValue(item) {
  if (item.semester !== undefined && item.semester !== null) {
    const raw = item.semester;
    if (typeof raw === "number") return raw;
    if (typeof raw === "string") {
      const num = parseInt(raw, 10);
      return isNaN(num) ? null : num;
    }
  }
  // Fallback: ambil digit terakhir dari tahun_akademik_id
  // Format: 20261 (ganjil, semester 1) atau 20262 (genap, semester 2)
  if (item.tahun_akademik_id) {
    return parseInt(item.tahun_akademik_id.toString().slice(-1), 10);
  }
  return null;
}

function _resolveProdiField(item) {
  if (typeof item.prodi === "object" && item.prodi !== null) {
    return {
      kode: item.prodi.id || item.prodi.kode || "",
      nama: item.prodi.nama_prodi || item.prodi.nama || "",
    };
  }
  return { kode: "", nama: "" };
}

/**
 * Merender daftar prodi pada dropdown dari activeClassesData.
 * Setiap item membawa data-kode (kode_prodi) agar sinkron dengan filter.
 */
function populateProdiOptions() {
  const container = document.getElementById("options-list-prodi");
  if (!container) return;

  const prodiMap = new Map();
  activeClassesData.forEach((item) => {
    let kode = "", nama = "";
    // Handle structure: prodi is object (API style from /api/akademik/kelas or /api/akademik/jadwal)
    if (typeof item.prodi === "object" && item.prodi !== null) {
      kode = item.prodi.id || item.prodi.kode || item.prodi_id || "";
      nama = item.prodi.nama_prodi || item.prodi.nama || "";
    } else if (item.prodi_id) {
      // fallback for flat structure
      kode = item.prodi_id;
      nama = item.nama_prodi || "";
    }
    // Only add to map if we have valid nama
    if (nama) {
      const key = String(kode || nama);
      if (!prodiMap.has(key)) {
        prodiMap.set(key, { kode, nama });
      }
    }
  });

  const items = [
    {
      kode: "",
      nama: "Semua Program Studi",
      active: true,
    },
  ];
  prodiMap.forEach((v) => items.push({ kode: v.kode, nama: v.nama, active: false }));

  container.innerHTML = items
    .map((it) => {
      const safeNama = it.nama.replace(/'/g, "\\'");
      const dataKode = it.kode === "" ? "" : `data-kode="${String(it.kode).replace(/"/g, "&quot;")}"`;
      const checkHtml = it.active
        ? '<i class="fa-solid fa-check check-icon"></i>'
        : '<i class="fa-solid fa-check check-icon" style="display:none"></i>';
      return `<div class="dropdown-item ${it.active ? "active" : ""}" ${dataKode} onclick="pilihProdi('${safeNama}', this)"><span>${it.nama}</span>${checkHtml}</div>`;
    })
    .join("") +
    '<div class="dropdown-no-result" id="prodi-no-result" style="display: none">Prodi tidak ditemukan</div>';
}

// ==========================================================================
// --- FITUR BARU: MANAJEMEN PENGISIAN PRESENSI PER KELAS ---
// ==========================================================================

/**
 * 1. Fungsi memicu perpindahan tampilan dari Daftar Kelas ke Form Isi Absen
 * Dipanggil dari tombol onclick="isiAbsenKelas(id)" di tabel utama
 *
 * Perbaikan: Gunakan endpoint yang benar:
 * - GET /api/akademik/kelas/{id_kelas} untuk detail kelas + dosen pengajar + mata kuliah
 * - GET /api/akademik/kelas/{id_kelas}/mahasiswa untuk daftar mahasiswa
 */
async function isiAbsenKelas(kelasId) {
  const token =
    localStorage.getItem("token") || localStorage.getItem("auth_token");

  try {
    const [resInfo, resSiswa] = await Promise.all([
      fetch(`${BASE_URL}/api/akademik/kelas/${kelasId}`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch(`${BASE_URL}/api/akademik/kelas/${kelasId}/mahasiswa`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);

    if (!resInfo.ok || !resSiswa.ok)
      throw new Error("Gagal mengambil detail data kelas dari server.");

    const dataInfo = await resInfo.json();

    // Response /mahasiswa bisa berupa array langsung atau terbungkus
    // { data: [...] } / { mahasiswa: [...] }. Normalisasi ke array.
    const rawSiswa = await resSiswa.json();
    const siswaArr = Array.isArray(rawSiswa)
      ? rawSiswa
      : rawSiswa.data ||
        rawSiswa.mahasiswa ||
        rawSiswa.mahasiswa_kelas_mk ||
        [];

    // Map data dari API response format:
    // GET /api/akademik/kelas/{id_kelas} returns { kelas, mahasiswa, dosen_pengajar }
    infoKelasAktif = {
      id: kelasId,
      nama_kelas: dataInfo.kelas?.nama_kelas || "-",
      kode_kelas: dataInfo.kelas?.kode_kelas || "-",
      prodi: dataInfo.kelas?.prodi?.nama_prodi || "-",
      // Ambil data mata kuliah dan dosen dari dosen_pengajar array
      nama_matkul: dataInfo.dosen_pengajar?.[0]?.mata_kuliah?.nama_mk || "-",
      sks: dataInfo.dosen_pengajar?.[0]?.mata_kuliah?.sks || 0,
      nama_dosen: dataInfo.dosen_pengajar?.[0]?.dosen?.name || "-",
      nip_dosen: dataInfo.dosen_pengajar?.[0]?.dosen?.nomor_identitas || "-",
      hari: dataInfo.dosen_pengajar?.[0]?.hari || "-",
      jam_kuliah: dataInfo.dosen_pengajar?.[0]?.jam_mulai
        ? `${dataInfo.dosen_pengajar[0].jam_mulai} - ${dataInfo.dosen_pengajar[0].jam_selesai}`
        : "-",
      ruang: dataInfo.dosen_pengajar?.[0]?.ruang || "-",
      // pertemuan_ke belum ada di endpoint ini, gunakan placeholder
      pertemuan_ke: 1,
    };

    dataSiswaKelasAktif = siswaArr.map((siswa) => ({
      ...siswa,
      // API mengembalikan "name", bukan "nama_mahasiswa"
      nama_mahasiswa: siswa.name || siswa.nama_mahasiswa || "-",
      nim: siswa.nim || "-",
      // id_mahasiswa_mk untuk payload simpan presensi
      id_mahasiswa_mk: siswa.id_mahasiswa_mk || siswa.id,
      status_kehadiran: siswa.status_kehadiran || "Hadir",
      keterangan: siswa.keterangan || "",
    }));

    renderHeaderStatistikPresensi();
    renderTabelInputPresensi();

    document.getElementById("main-list-presensi-card").style.display = "none";
    document.getElementById("detail-input-presensi-card").style.display =
      "block";

    const pageTitle = document.getElementById("dynamic-page-title");
    if (pageTitle) pageTitle.textContent = "Isi Presensi Kelas";
  } catch (error) {
    alert("❌ Error: " + error.message);
  }
}

/**
 * 2. Merender Banner Info Kelas & Blok Statistik Atas (Warna Gelap)
 */
function renderHeaderStatistikPresensi() {
  const bannerContainer = document.getElementById("presensi-banner-info");
  if (!bannerContainer) return;

  const totalSiswa = dataSiswaKelasAktif.length;
  const jmlHadir = dataSiswaKelasAktif.filter(
    (s) => s.status_kehadiran === "Hadir",
  ).length;
  const jmlSakit = dataSiswaKelasAktif.filter(
    (s) => s.status_kehadiran === "Sakit",
  ).length;
  const jmlIzin = dataSiswaKelasAktif.filter(
    (s) => s.status_kehadiran === "Izin",
  ).length;
  const jmlAlpa = dataSiswaKelasAktif.filter(
    (s) => s.status_kehadiran === "Alpa",
  ).length;

  // Format pertemuan ke dengan leading zero
  const pertemuanKe = String(infoKelasAktif.pertemuan_ke || 1).padStart(2, "0");

  // Format nama matkul dan nama kelas dengan fallback
  const namaMatkul = infoKelasAktif.nama_matkul || "-";
  const namaKelas = infoKelasAktif.nama_kelas || infoKelasAktif.kode_kelas || "-";
  const namaDosen = infoKelasAktif.nama_dosen || "-";
  const jamKuliah = infoKelasAktif.jam_kuliah || "-";
  const hari = infoKelasAktif.hari || "-";
  const ruang = infoKelasAktif.ruang || "-";

  bannerContainer.innerHTML = `
    <div class="banner-left">
      <div class="pertemuan-badge">${pertemuanKe} <span class="sub-pb">PERTEMUAN</span></div>
      <div class="banner-text-details">
        <h3>${namaMatkul} - Kelas ${namaKelas}</h3>
        <p>• ${hari} &nbsp;&nbsp; • ${jamKuliah} &nbsp;&nbsp; • Ruang: ${ruang} &nbsp;&nbsp; • Dosen: ${namaDosen}</p>
      </div>
    </div>
    <div class="banner-right-stats">
      <div class="stat-box"><strong>${totalSiswa}</strong><span>TOTAL</span></div>
      <div class="stat-box text-green"><strong>${jmlHadir}</strong><span>HADIR</span></div>
      <div class="stat-box"><strong>${totalSiswa - (jmlHadir + jmlSakit + jmlIzin + jmlAlpa)}</strong><span>BELUM ABSEN</span></div>
      <div class="stat-box text-orange"><strong>${jmlSakit}</strong><span>SAKIT</span></div>
      <div class="stat-box text-blue"><strong>${jmlIzin}</strong><span>IZIN</span></div>
      <div class="stat-box text-red"><strong>${jmlAlpa}</strong><span>ALPA</span></div>
    </div>
  `;
}

/**
 * 3. Merender Tabel Daftar Mahasiswa beserta Button Group Opsi Kehadiran
 */
function renderTabelInputPresensi() {
  const tbody = document.getElementById("table-body-input-presensi");
  if (!tbody) return;

  tbody.innerHTML = "";
  dataSiswaKelasAktif.forEach((siswa, index) => {
    const tr = document.createElement("tr");

    const isHadir =
      siswa.status_kehadiran === "Hadir"
        ? "btn-opt hadir active"
        : "btn-opt default";
    const isSakit =
      siswa.status_kehadiran === "Sakit"
        ? "btn-opt sakit active"
        : "btn-opt default";
    const isIzin =
      siswa.status_kehadiran === "Izin"
        ? "btn-opt izin active"
        : "btn-opt default";
    const isAlpa =
      siswa.status_kehadiran === "Alpa"
        ? "btn-opt alpa active"
        : "btn-opt default";

    const inisial = (siswa.nama_mahasiswa || "M")
      .split(" ")
      .map((n) => n[0])
      .join("")
      .substring(0, 2)
      .toUpperCase();

    tr.innerHTML = `
      <td style="text-align: center; color: #94a3b8;">${index + 1}</td>
      <td style="font-weight: 500; color: #64748b;">${siswa.nim}</td>
      <td>
        <div class="student-profile-cell">
          <div class="avatar-student">${inisial}</div>
          <span class="student-name-text">${siswa.nama_mahasiswa}</span>
        </div>
      </td>
      <td>
        <div class="presence-options-group">
          <button type="button" class="${isHadir}" onclick="ubahStatusSiswaSatuKehadiran(${index}, 'Hadir')">H</button>
          <button type="button" class="${isSakit}" onclick="ubahStatusSiswaSatuKehadiran(${index}, 'Sakit')">S</button>
          <button type="button" class="${isIzin}" onclick="ubahStatusSiswaSatuKehadiran(${index}, 'Izin')">I</button>
          <button type="button" class="${isAlpa}" onclick="ubahStatusSiswaSatuKehadiran(${index}, 'Alpa')">A</button>
        </div>
      </td>
      <td>
        <input type="text" class="input-keterangan-presensi" 
          value="${siswa.keterangan}" 
          placeholder="Tambahkan catatan..." 
          onchange="updateKeteranganSiswaLokal(${index}, this.value)">
      </td>
    `;
    tbody.appendChild(tr);
  });
}

/**
 * 4. Mengubah Status Kehadiran Individu Secara Real-Time di Array Lokal
 */
function ubahStatusSiswaSatuKehadiran(index, statusBaru) {
  dataSiswaKelasAktif[index].status_kehadiran = statusBaru;
  renderHeaderStatistikPresensi();
  renderTabelInputPresensi();
}

/**
 * 5. Update Input Teks Keterangan Sakit/Izin ke Array Lokal
 */
function updateKeteranganSiswaLokal(index, teks) {
  dataSiswaKelasAktif[index].keterangan = teks;
}

/**
 * 6. Fitur Cepat Tombol: "Hadirkan Semua"
 */
function hadirkanSemuaMahasiswa() {
  dataSiswaKelasAktif.forEach((siswa) => {
    siswa.status_kehadiran = "Hadir";
  });
  renderHeaderStatistikPresensi();
  renderTabelInputPresensi();
}

/**
 * 7. Kirim Bundle Koleksi Data Presensi Kelas ke Server (Simpan Data)
 *
 * Perbaikan: Gunakan endpoint resmi dari dokumentasi API:
 * POST /api/akademik/jadwal/{jadwalId}/pertemuan/{pertemuanKe}/presensi
 * Body: { presensi: [{ id_mahasiswa_mk, status }] }
 */
async function simpanBundlePresensiKeServer() {
  const token =
    localStorage.getItem("token") || localStorage.getItem("auth_token");
  const btnSimpan = document.getElementById("btn-submit-bundle-presensi");

  btnSimpan.textContent = "Menyimpan...";
  btnSimpan.disabled = true;

  const pertemuanKe = infoKelasAktif.pertemuan_ke || 1;
  const jadwalId = infoKelasAktif.id;

  // Map status dari "Hadir/Sakit/Izin/Alpa" ke format API "H/S/I/A"
  const statusMap = {
    "Hadir": "H",
    "Sakit": "S",
    "Izin": "I",
    "Alpa": "A",
  };

  const payload = {
    presensi: dataSiswaKelasAktif.map((s) => ({
      id_mahasiswa_mk: s.id_mahasiswa_mk || s.id,
      status: statusMap[s.status_kehadiran] || "H",
    })),
  };

  try {
    const response = await fetch(
      `${BASE_URL}/api/akademik/jadwal/${jadwalId}/pertemuan/${pertemuanKe}/presensi`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      }
    );

    if (!response.ok) {
      // Jika endpoint jadwal tidak ada, coba fallback ke endpoint lama
      const fallbackPayload = {
        kelas_id: jadwalId,
        pertemuan: pertemuanKe,
        data_presensi: dataSiswaKelasAktif.map((s) => ({
          nim: s.nim,
          status: s.status_kehadiran,
          catatan: s.keterangan,
        })),
      };
      const fallbackResponse = await fetch(
        `${BASE_URL}/api/presensi/simpan-bundle`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(fallbackPayload),
        }
      );
      if (!fallbackResponse.ok) {
        throw new Error("Gagal mengirim rekap presensi ke VPS.");
      }
    }

    alert("Presensi Berhasil Disimpan ke Sistem SIMPADU POLIBAN!");
    // Refresh progress kelas lokal
    const updated = activeClassesData.find(
      (i) => String(i.id) === String(infoKelasAktif.id)
    );
    if (updated) {
      updated.pertemuan_saat_ini = (updated.pertemuan_saat_ini || 0) + 1;
    }
    infoKelasAktif.pertemuan_ke = (infoKelasAktif.pertemuan_ke || 0) + 1;
    kembaliKeDaftarKelas();
  } catch (error) {
    alert("❌ Gagal Menyimpan: " + error.message);
  } finally {
    btnSimpan.textContent = "Simpan Data";
    btnSimpan.disabled = false;
  }
}

/**
 * 8. Fungsi untuk kembali ke tampilan daftar kelas
 */
function kembaliKeDaftarKelas() {
  document.getElementById("detail-input-presensi-card").style.display = "none";
  document.getElementById("main-list-presensi-card").style.display = "block";
  const pageTitle = document.getElementById("dynamic-page-title");
  if (pageTitle) pageTitle.textContent = "Presensi Mahasiswa";
}

// Data Struktur Rekap Matriks P1-P16 (akan diisi dari API saat buka rekap)
let dataMatrixMahasiswa = [];

/**
 * Membuka Halaman Matriks Rekap Absen
 * @param {string} namaKelas
 * @param {string} namaMatkul
 * @param {string} namaDosen
 * @param {string|number} kelasId - id kelas untuk fetch rekap dari API
 */
async function bukaRekapMatrixKelas(namaKelas, namaMatkul, namaDosen, kelasId) {
  // Update teks informasi komponen header rekap
  document.getElementById("rekap-subtitle-kelas").textContent = `${namaMatkul} - Dosen : ${namaDosen}`;
  document.getElementById("badge-kelas-nama").textContent = `Kelas ${namaKelas}`;

  // Sembunyikan halaman utama, tampilkan halaman rekap matriks
  document.getElementById("main-list-presensi-card").style.display = "none";
  document.getElementById("detail-rekap-presensi-card").style.display = "block";
  document.getElementById("dynamic-page-title").innerText = "Detail Kehadiran Mahasiswa";

  // Reset data matrix
  dataMatrixMahasiswa = [];

  // Coba fetch data mahasiswa untuk rekap matrix
  if (kelasId) {
    const token =
      localStorage.getItem("token") || localStorage.getItem("auth_token");
    try {
      // Fetch mahasiswa di kelas tersebut
      const resMahasiswa = await fetch(
        `${BASE_URL}/api/akademik/kelas/${kelasId}/mahasiswa`,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (resMahasiswa.ok) {
        const mahasiswaList = await resMahasiswa.json();
        // Buat matrix dengan status default "-" untuk semua pertemuan
        // Karena tidak ada endpoint rekap specific, gunakan data mahasiswa dengan status default
        dataMatrixMahasiswa = mahasiswaList.map((mhs, index) => ({
          nim: mhs.nim || mhs.nim_mahasiswa || "",
          nama: mhs.nama || mhs.nama_mahasiswa || "",
          p: Array(16).fill("-"), // Default status untuk semua pertemuan
          h: 0,
          s: 0,
          i: 0,
          a: 0,
        }));
      }
    } catch (e) {
      console.warn("Gagal fetch data mahasiswa untuk rekap matrix:", e);
    }
  }

  // Fallback dummy jika data kosong
  if (dataMatrixMahasiswa.length === 0) {
    dataMatrixMahasiswa = [
      { nim: "C030322001", nama: "Ahmad Reza Pratama", p: ["H","H","H","H","H","-","-","-","-","-","-","-","-","-","-","-"], h: 5, s: 0, i: 0, a: 0 },
      { nim: "C030322002", nama: "Budi Santoso",         p: ["H","H","S","H","S","-","-","-","-","-","-","-","-","-","-","-"], h: 3, s: 2, i: 0, a: 0 },
      { nim: "C030322003", nama: "Citra Kirana",         p: ["H","H","H","A","A","-","-","-","-","-","-","-","-","-","-","-"], h: 3, s: 0, i: 0, a: 2 },
      { nim: "C030322004", nama: "Dimas Anggara",        p: ["H","I","H","H","-","-","-","-","-","-","-","-","-","-","-","-"], h: 3, s: 0, i: 1, a: 0 },
      { nim: "C030322005", nama: "Eka Putri",            p: ["H","H","H","H","I","-","-","-","-","-","-","-","-","-","-","-"], h: 4, s: 0, i: 1, a: 0 },
    ];
  }

  renderMatrixTable();
}

/**
 * Memproses rendering baris ke dalam tabel matriks secara presisi
 */
function renderMatrixTable() {
  const tbody = document.getElementById("table-body-rekap-matrix");
  tbody.innerHTML = "";

  dataMatrixMahasiswa.forEach(mhs => {
    const tr = document.createElement("tr");

    // 1. Buat kolom nama & nim
    let rowHTML = `
      <td>
        <div class="matrix-mhs-info">
          <span class="matrix-mhs-name">${mhs.nama}</span>
          <span class="matrix-mhs-nim">${mhs.nim}</span>
        </div>
      </td>
    `;

    // 2. Loop status P1 s.d P16 untuk membuat lingkaran icon kecil
    mhs.p.forEach(status => {
      let badgeHTML = "";
      if (status === "H") {
        badgeHTML = `<span class="badge-status-dot bg-hadir"><i class="fa-solid fa-check"></i></span>`;
      } else if (status === "S") {
        badgeHTML = `<span class="badge-status-dot bg-sakit">S</span>`;
      } else if (status === "I") {
        badgeHTML = `<span class="badge-status-dot bg-izin">I</span>`;
      } else if (status === "A") {
        badgeHTML = `<span class="badge-status-dot bg-alpa"><i class="fa-solid fa-xmark"></i></span>`;
      } else {
        badgeHTML = `<span class="badge-status-dot bg-belum">-</span>`;
      }

      rowHTML += `<td class="cell-p-status">${badgeHTML}</td>`;
    });

    // 3. Tambahkan kolom total rekap angka di sisi paling kanan
    rowHTML += `
      <td class="cell-total total-h">${mhs.h}</td>
      <td class="cell-total total-s">${mhs.s}</td>
      <td class="cell-total total-i">${mhs.i}</td>
      <td class="cell-total total-a">${mhs.a}</td>
    `;

    tr.innerHTML = rowHTML;
    tbody.appendChild(tr);
  });

  // Update info jumlah mahasiswa di bawah tabel
  document.getElementById("total-mahasiswa-rekap-text").textContent = `Menampilkan ${dataMatrixMahasiswa.length} dari total 28 Mahasiswa`;
}

/**
 * Fungsi tombol untuk kembali ke daftar kelas utama
 */
function kembaliKeDaftarUtama() {
  document.getElementById("detail-rekap-presensi-card").style.display = "none";
  document.getElementById("main-list-presensi-card").style.display = "block";
  document.getElementById("dynamic-page-title").innerText = "Presensi Mahasiswa";
}

/**
 * Membuka atau menutup menu list dropdown tahun akademik
 */
function toggleDropdownTahun() {
  const dropdown = document.getElementById("dropdown-tahun-akademik");
  dropdown.classList.toggle("open");
}

/**
 * Memilih opsi tahun akademik, merubah label text, dan memfilter data
 */
function pilihTahun(valueTahun, element) {
  // 1. Perbarui teks pada trigger utama tampilan (pakai label dari <span> klik)
  const labelTahun = element?.querySelector("span")?.textContent || valueTahun;
  document.getElementById("selected-text-tahun").innerText = "Tahun : " + labelTahun;

  // 2. Bersihkan status active dari item dropdown sebelumnya
  const menuList = document.getElementById("dropdown-menu-list-tahun");
  const allItems = menuList.getElementsByClassName("dropdown-item");
  for (let item of allItems) {
    item.classList.remove("active");
  }
  
  // 3. Tambahkan status active ke opsi yang baru saja dipilih
  element.classList.add("active");
  document.getElementById("dropdown-tahun-akademik").classList.remove("open");
  
  // 4. Update filter global dan render ulang tabel.
  // valueTahun selalu berupa tahun_akademik_id numerik (mis. "20262"),
  // disimpan sebagai string agar cocok dengan perbandingan di renderActiveClassesTable.
  currentFilterTahun = String(valueTahun).split(' ')[0];
  renderActiveClassesTable();
}

/**
 * Event Listener global untuk menutup dropdown otomatis saat klik di luar area
 */
document.addEventListener("click", function (event) {
  const dropdownProdi = document.getElementById("dropdown-prodi");
  const dropdownTahun = document.getElementById("dropdown-tahun-akademik");

  // Jika klik berada di luar area komponen dropdown prodi dan tahun, tutup paksa menu list
  if (
    dropdownProdi &&
    !dropdownProdi.contains(event.target) &&
    dropdownTahun &&
    !dropdownTahun.contains(event.target)
  ) {
    tutupSemuaDropdown();
  }
});

/**
 * Membuka / menutup dropdown Program Studi
 */
function toggleDropdownProdi() {
  const dropdown = document.getElementById("dropdown-prodi");
  const isOpening = !dropdown.classList.contains("open");

  // Tutup semua dropdown lain terlebih dahulu agar tidak bertabrakan
  tutupSemuaDropdown();

  if (isOpening) {
    dropdown.classList.add("open");
    // Fokuskan kursor otomatis ke kotak input pencarian saat terbuka
    setTimeout(() => {
      document.getElementById("input-search-prodi").focus();
    }, 50);
  }
}

/**
 * Memfilter daftar program studi berdasarkan input teks user
 */
function filterOpsiProdi() {
  const input = document.getElementById("input-search-prodi");
  const filter = input.value.toLowerCase();
  const container = document.getElementById("options-list-prodi");
  const items = container.getElementsByClassName("dropdown-item");
  const noResult = document.getElementById("prodi-no-result");
  let matchCount = 0;

  // Loop semua item prodi, sembunyikan jika teks tidak cocok
  for (let i = 0; i < items.length; i++) {
    const txtValue = items[i].textContent || items[i].innerText;
    if (txtValue.toLowerCase().indexOf(filter) > -1) {
      items[i].style.display = "";
      matchCount++;
    } else {
      items[i].style.display = "none";
    }
  }

  // Tampilkan pesan "Prodi tidak ditemukan" jika tidak ada yang cocok
  noResult.style.display = matchCount === 0 ? "block" : "none";
}

/**
 * Memilih program studi terpilih
 */
function pilihProdi(valueProdi, element) {
  document.getElementById("selected-text-prodi").innerText = valueProdi;

  // Reset status active dari opsi prodi lama
  const items = document
    .getElementById("options-list-prodi")
    .getElementsByClassName("dropdown-item");
  for (let item of items) {
    item.classList.remove("active");
  }

  element.classList.add("active");
  document.getElementById("dropdown-prodi").classList.remove("open");

  // Reset input pencarian saat dropdown ditutup
  document.getElementById("input-search-prodi").value = "";
  filterOpsiProdi();

  currentFilterProdi =
    valueProdi === "Semua Program Studi"
      ? ""
      : (element.dataset.kode || valueProdi);
  renderActiveClassesTable();
}

/**
 * Fungsi helper untuk menutup semua dropdown kustom yang sedang terbuka
 */
function tutupSemuaDropdown() {
  const dropdownProdi = document.getElementById("dropdown-prodi");
  if (dropdownProdi) dropdownProdi.classList.remove("open");

  const dropdownTahun = document.getElementById("dropdown-tahun-akademik");
  if (dropdownTahun) dropdownTahun.classList.remove("open");
}
