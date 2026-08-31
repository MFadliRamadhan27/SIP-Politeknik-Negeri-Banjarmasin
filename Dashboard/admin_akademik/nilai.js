document.addEventListener("DOMContentLoaded", () => {
  const API_BASE_URL = `${API_ROOT}/api/akademik`;
  const token = localStorage.getItem("token");

  if (!token) {
    window.location.href = "/loginbaru/baru.html";
    return;
  }

  function getAuthHeaders() {
    return {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    };
  }

  // Element Selectors
  const tableBody = document.getElementById("nilai-table-body");
  const searchInput = document.getElementById("search-input");
  const filterKelas = document.getElementById("filter-kelas");
  const filterMatkul = document.getElementById("filter-matkul");

  const kelasListContainer = document.getElementById("kelas-list-container");
  const matkulListContainer = document.getElementById("matkul-list-container");

  const modalEdit = document.getElementById("modal-edit-nilai");
  const formEditNilai = document.getElementById("form-edit-nilai");
  const btnCloseModal = document.getElementById("btn-close-modal");
  const btnCancelModal = document.getElementById("btn-cancel-modal");

  // State Management
  let allMahasiswaData = [];
  let filteredData = [];
  let currentPage = 1;
  const perPage = 10;
  let currentModalData = null;

  function getDummyNilai(item, index = 0) {
    const nilaiList = [88, 55, 78.5, 92, 66, 84, 71, 60, 95, 73.5];
    const nilaiAkhir = nilaiList[(item.id + index) % nilaiList.length];
    let grade = "E";

    if (nilaiAkhir >= 85) grade = "A";
    else if (nilaiAkhir >= 80) grade = "B+";
    else if (nilaiAkhir >= 70) grade = "B";
    else if (nilaiAkhir >= 65) grade = "C+";
    else if (nilaiAkhir >= 60) grade = "C";
    else if (nilaiAkhir >= 50) grade = "D";

    return {
      nilaiAkhir,
      grade,
      keterangan: nilaiAkhir >= 60 ? "Lulus" : "Tidak Lulus",
    };
  }

  function getGradeClass(grade) {
    const gUpper = (grade || "E").toUpperCase();
    if (gUpper === "A") return "grade-a";
    if (gUpper === "B+") return "grade-b-plus";
    if (gUpper === "B") return "grade-b";
    if (gUpper === "C+") return "grade-c-plus";
    if (gUpper === "C") return "grade-c";
    if (gUpper === "D") return "grade-d";
    return "grade-e";
  }

  // 1. DYNAMIC PROFILE
  function initDynamicProfile() {
    const loggedInName = localStorage.getItem("name") || "Admin Akademik";
    const adminNameEl = document.getElementById("admin-name");
    const adminAvatarEl = document.getElementById("admin-avatar");

    if (adminNameEl) adminNameEl.innerText = loggedInName;

    if (adminAvatarEl) {
      const initials = loggedInName
        .split(" ")
        .filter((n) => n.length > 0)
        .map((n) => n[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();
      adminAvatarEl.innerText = initials || "AA";
    }
  }

  // 2. CUSTOM DROPDOWNS INITIALIZATION
  function initCustomDropdowns() {
    document.querySelectorAll(".custom-dropdown").forEach((dropdown) => {
      const trigger = dropdown.querySelector(".dropdown-trigger");
      const hiddenInput = dropdown.querySelector("input[type='hidden']");
      const selectedSpan = dropdown.querySelector("span[id^='selected-']");

      trigger.addEventListener("click", (e) => {
        e.stopPropagation();
        // Close others
        document.querySelectorAll(".custom-dropdown").forEach((d) => {
          if (d !== dropdown) d.classList.remove("show");
        });
        dropdown.classList.toggle("show");
      });

      dropdown.addEventListener("click", (e) => {
        const li = e.target.closest("li");
        if (li) {
          const val = li.getAttribute("data-value");
          const text = li.textContent.trim();

          hiddenInput.value = val;
          selectedSpan.textContent = text;

          dropdown
            .querySelectorAll("li")
            .forEach((item) => item.classList.remove("active"));
          li.classList.add("active");
          dropdown.classList.remove("show");

          applyFilterAndSearch();
        }
      });
    });

    document.addEventListener("click", () => {
      document
        .querySelectorAll(".custom-dropdown")
        .forEach((d) => d.classList.remove("show"));
    });
  }

  // 3. FETCH DROPDOWN OPTIONS (Kelas & Mata Kuliah)
  async function fetchDropdownOptions() {
    try {
      const [resKelas, resMK] = await Promise.all([
        fetch(`${API_BASE_URL}/kelas`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/mata-kuliah`, { headers: getAuthHeaders() }),
      ]);

      if (resKelas.ok) {
        const dataKelas = await resKelas.json();
        const listKelas = Array.isArray(dataKelas) ? dataKelas : dataKelas.data || [];
        kelasListContainer.innerHTML = `<li class="active" data-value="">Semua Kelas</li>`;
        listKelas.forEach((k) => {
          const li = document.createElement("li");
          li.setAttribute("data-value", String(k.id));
          li.textContent = k.nama_kelas || k.kode_kelas;
          kelasListContainer.appendChild(li);
        });
      }

      if (resMK.ok) {
        const dataMK = await resMK.json();
        const listMK = Array.isArray(dataMK) ? dataMK : dataMK.data || [];
        matkulListContainer.innerHTML = `<li class="active" data-value="">Semua Mata Kuliah</li>`;
        listMK.forEach((mk) => {
          const li = document.createElement("li");
          li.setAttribute("data-value", String(mk.id || mk.id_mk));
          li.textContent = mk.nama_mk;
          matkulListContainer.appendChild(li);
        });
      }
    } catch (err) {
      console.error("Gagal memuat opsi filter:", err);
    }
  }

  // 4. FETCH DATA PLOTTING MAHASISWA, KELAS, DAN MATA KULIAH
  async function fetchNilaiData() {
    if (!tableBody) return;
    tableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 24px;">Memuat data mahasiswa...</td></tr>`;

    try {
      const response = await fetch(`${API_BASE_URL}/mahasiswa-kelas`, {
        method: "GET",
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        throw new Error(`HTTP Error: ${response.status}`);
      }

      const data = await response.json();
      allMahasiswaData = Array.isArray(data) ? data : data.data || [];
      applyFilterAndSearch();
    } catch (error) {
      console.error("Error Fetch Mahasiswa:", error);
      tableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#ef4444; font-weight:600; padding: 24px;">Data mahasiswa tidak dapat di-load: "${error.message}"</td></tr>`;
      updatePaginationInfo(0, 0);
    }
  }

  // 5. FILTER & SEARCH REALTIME
  function applyFilterAndSearch() {
    const keyword = (searchInput ? searchInput.value : "").toLowerCase().trim();
    const selectedKelasVal = filterKelas.value;
    const selectedMatkulVal = filterMatkul.value;

    filteredData = allMahasiswaData.filter((item) => {
      const mhsName = (item.mahasiswa ? item.mahasiswa.name : "").toLowerCase();
      const mhsNim = (item.mahasiswa ? item.mahasiswa.nomor_identitas : item.nim || "").toLowerCase();
      const kelasText = (item.kelas ? item.kelas.nama_kelas : "").toLowerCase();
      const mkText = (item.mata_kuliah ? item.mata_kuliah.nama_mk : "").toLowerCase();

      const matchesSearch =
        mhsName.includes(keyword) ||
        mhsNim.includes(keyword) ||
        kelasText.includes(keyword) ||
        mkText.includes(keyword);

      const matchesKelas =
        !selectedKelasVal || String(item.id_kelas) === selectedKelasVal;
      const matchesMatkul =
        !selectedMatkulVal || String(item.mata_kuliah_id) === selectedMatkulVal;

      return matchesSearch && matchesKelas && matchesMatkul;
    });

    currentPage = 1;
    renderTable();
  }

  if (searchInput) {
    searchInput.addEventListener("input", applyFilterAndSearch);
  }

  // 6. RENDER TABLE & PAGINATION
  function renderTable() {
    if (!tableBody) return;
    tableBody.innerHTML = "";

    const total = filteredData.length;

    if (total === 0) {
      tableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 24px; color:#64748b;">Data mahasiswa tidak ditemukan.</td></tr>`;
      updatePaginationInfo(0, 0);
      renderPaginationControls(0);
      return;
    }

    const start = (currentPage - 1) * perPage;
    const end = Math.min(start + perPage, total);
    const pageData = filteredData.slice(start, end);

    pageData.forEach((item) => {
      const tr = document.createElement("tr");
      const mhsName = item.mahasiswa ? item.mahasiswa.name : "Mahasiswa";
      const mhsNim = item.mahasiswa ? item.mahasiswa.nomor_identitas : item.nim || "-";
      const matkulName = item.mata_kuliah ? item.mata_kuliah.nama_mk : "-";
      const kelasName = item.kelas ? item.kelas.nama_kelas || item.kelas.kode_kelas : "-";
      const dummyNilai = getDummyNilai({ id: item.id_mahasiswa_mk || 0 });
      const isLulus = dummyNilai.keterangan === "Lulus";
      const ketClass = isLulus ? "lulus" : "tidak-lulus";

      const initials = mhsName
        .split(" ")
        .filter((n) => n.length > 0)
        .map((n) => n[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();

      const avatarTheme = item.role_id === 6 ? "blue" : "gray";

      tr.innerHTML = `
        <td>
          <div class="mhs-info-cell">
            <div class="mhs-avatar-badge ${avatarTheme}">${initials}</div>
            <div class="mhs-text-details">
              <span class="mhs-name">${mhsName}</span>
              <span class="mhs-nim">NIM: ${mhsNim}</span>
            </div>
          </div>
        </td>
        <td>${matkulName}</td>
        <td>${kelasName}</td>
      <td style="text-align: center; font-weight: 700; color: #0f172a;">${dummyNilai.nilaiAkhir.toFixed(2)}</td>
      <td style="text-align: center;">
        <span class="grade-badge ${getGradeClass(dummyNilai.grade)}">${dummyNilai.grade}</span>
      </td>
      <td>
        <span class="status-badge-custom ${ketClass}">
          <span class="dot-indicator"></span>
          ${dummyNilai.keterangan}
        </span>
      </td>

        <td style="text-align: center;">
          <button class="btn-action-edit" title="Ubah Nilai" data-id="${item.id}">
            <i class="fas fa-pen"></i>
          </button>
        </td>
      `;

      const editBtn = tr.querySelector(".btn-action-edit");
      editBtn.addEventListener("click", () => openEditModal(item));

      tableBody.appendChild(tr);
    });

    updatePaginationInfo(start + 1, end, total);
    renderPaginationControls(total);
  }

  function updatePaginationInfo(start, end, total = filteredData.length) {
    const currentCountEl = document.getElementById("current-count");
    const totalCountEl = document.getElementById("total-count");

    if (currentCountEl) currentCountEl.innerText = total > 0 ? `${start}-${end}` : "0";
    if (totalCountEl) totalCountEl.innerText = total;
  }

  function renderPaginationControls(total) {
    const controlsContainer = document.getElementById("pagination-controls");
    if (!controlsContainer) return;

    controlsContainer.innerHTML = "";
    const totalPages = Math.ceil(total / perPage);

    if (totalPages <= 1) return;

    const getWindowPages = () => {
      if (totalPages <= 3) return Array.from({ length: totalPages }, (_, i) => i + 1);

      if (currentPage <= 2) return [1, 2, 3];
      if (currentPage >= totalPages - 1) return [totalPages - 2, totalPages - 1, totalPages];
      return [currentPage - 1, currentPage, currentPage + 1];
    };

    const createPageButton = (pageNumber) => {
      const pageBtn = document.createElement("button");
      pageBtn.className = `page-btn ${pageNumber === currentPage ? "active" : ""}`;
      pageBtn.innerText = pageNumber;
      pageBtn.addEventListener("click", () => {
        currentPage = pageNumber;
        renderTable();
      });
      return pageBtn;
    };

    const prevBtn = document.createElement("button");
    prevBtn.className = "page-btn";
    prevBtn.innerHTML = `<i class="fas fa-chevron-left"></i>`;
    prevBtn.disabled = currentPage === 1;
    prevBtn.addEventListener("click", () => {
      if (currentPage > 1) {
        currentPage--;
        renderTable();
      }
    });
    controlsContainer.appendChild(prevBtn);

    getWindowPages().forEach((pageNumber) => {
      controlsContainer.appendChild(createPageButton(pageNumber));
    });

    const nextBtn = document.createElement("button");
    nextBtn.className = "page-btn";
    nextBtn.innerHTML = `<i class="fas fa-chevron-right"></i>`;
    nextBtn.disabled = currentPage === totalPages;
    nextBtn.addEventListener("click", () => {
      if (currentPage < totalPages) {
        currentPage++;
        renderTable();
      }
    });
    controlsContainer.appendChild(nextBtn);
  }

  // 7. MODAL EDIT NILAI LOGIC
  function openEditModal(data) {
    if (!modalEdit) return;

    currentModalData = data;
    const dummyNilai = getDummyNilai({ id: data.id_mahasiswa_mk || 0 });

    document.getElementById("edit-user-id").value = data.mahasiswa ? data.mahasiswa.id : "";
    document.getElementById("edit-mk-id").value = data.mata_kuliah_id || "";
    document.getElementById("edit-kelas-id").value = data.id_kelas || "";

    document.getElementById("edit-mhs-nama").innerText = data.mahasiswa ? data.mahasiswa.name : "-";
    document.getElementById("edit-mhs-nim").innerText = data.mahasiswa ? data.mahasiswa.nomor_identitas : data.nim || "-";
    document.getElementById("edit-mk-nama").innerText = data.mata_kuliah ? data.mata_kuliah.nama_mk : "-";
    document.getElementById("edit-kelas-nama").innerText = data.kelas ? data.kelas.nama_kelas || data.kelas.kode_kelas : "-";

    document.getElementById("edit-nilai-akhir").value = dummyNilai.nilaiAkhir;
    document.getElementById("edit-grade").value = dummyNilai.grade;
    document.getElementById("edit-keterangan").value = dummyNilai.keterangan;

    modalEdit.classList.add("show");
  }

  function closeModal() {
    if (modalEdit) modalEdit.classList.remove("show");
  }

  if (btnCloseModal) btnCloseModal.addEventListener("click", closeModal);
  if (btnCancelModal) btnCancelModal.addEventListener("click", closeModal);

  if (modalEdit) {
    modalEdit.addEventListener("click", (e) => {
      if (e.target === modalEdit) closeModal();
    });
  }

  // 8. SUBMIT EDIT NILAI (POST /api/akademik/nilais)
  if (formEditNilai) {
    formEditNilai.addEventListener("submit", async (e) => {
      e.preventDefault();

      const submitBtn = formEditNilai.querySelector('button[type="submit"]');
      const originalText = submitBtn.innerText;
      const payload = {
        user_id: parseInt(document.getElementById("edit-user-id").value),
        mata_kuliah_id: parseInt(document.getElementById("edit-mk-id").value),
        kelas_id: parseInt(document.getElementById("edit-kelas-id").value),
        nilai_akhir: parseFloat(document.getElementById("edit-nilai-akhir").value),
        grade: document.getElementById("edit-grade").value,
        keterangan: document.getElementById("edit-keterangan").value,
      };

      if (!payload.user_id || !payload.mata_kuliah_id || !payload.kelas_id) {
        alert("Data mahasiswa, mata kuliah, atau kelas belum dipilih.");
        return;
      }

      try {
        submitBtn.disabled = true;
        submitBtn.innerText = "Memproses...";

        const response = await fetch(`${API_BASE_URL}/nilais`, {
          method: "POST",
          headers: getAuthHeaders(),
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const errRes = await response.json().catch(() => ({}));
          throw new Error(errRes.message || `Status Code: ${response.status}`);
        }

        alert("Berhasil! Perubahan nilai mahasiswa telah disimpan.");
        closeModal();
        fetchNilaiData();
      } catch (err) {
        console.error("Error Submit Nilai:", err);
        alert(`Gagal menyimpan perubahan nilai: ${err.message}`);
      } finally {
        submitBtn.disabled = false;
        submitBtn.innerText = originalText;
      }
    });
  }

  // EXECUTE INITIALIZATION
  initDynamicProfile();
  initCustomDropdowns();
  fetchDropdownOptions();
  fetchNilaiData();
});
