// ==========================================================================
// KONFIGURASI API SIMPADU
// ==========================================================================
// File ini menyediakan URL dasar API secara dinamis berdasarkan hostname.
// Tidak perlu ubah manual saat pindah server/dev/production.
//
// CARA KERJA:
// - Jika akses frontend via localhost/127.0.0.1 → API otomatis pakai localhost:8000
// - Jika akses frontend via IP lain (misal 10.51.46.xxx) → API otomatis pakai IP yang sama
//
// CONTOH PENGGUNAAN:
// - Untuk endpoint yang butuh path /api/akademik:
//   fetch(`${API_ROOT}/api/akademik/dosen`)
// - Untuk endpoint lain:
//   fetch(`${API_ROOT}/api/user`)
// ==========================================================================

const API_ROOT = (() => {
  const hostname = window.location.hostname;

  // Jika dijalankan di localhost (development)
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return "http://127.0.0.1:8000";
  }

  // Default: pakai hostname yang sama dengan frontend (hanya beda port)
  return `http://${hostname}:8000`;
})();

// Untuk backward compatibility, ekspor juga sebagai BASE_URL
const BASE_URL = API_ROOT;
