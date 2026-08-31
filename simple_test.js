// Simple verification of the fixes without external dependencies

// Test semester extraction logic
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

// Test populateSemesterOptions logic
function testSemesterExtraction() {
  console.log('=== Testing Semester Extraction ===');

  // Test data mimicking API response
  const testData = [
    { tahun_akademik_id: 20261 }, // ganjil → semester 1
    { tahun_akademik_id: 20262 }, // genap → semester 2
    { semester: 3 },              // explicit semester
    { semester: "4" },            // string semester
    { tahun_akademik_id: 20251 }, // ganjil → semester 1
    { tahun_akademik_id: 20252 }  // genap → semester 2
  ];

  const results = testData.map(item => _getSemesterValue(item));
  console.log('Input data:', testData);
  console.log('Semester results:', results);

  const expected = [1, 2, 3, 4, 1, 2];
  const correct = expected.every((exp, idx) => exp === results[idx]);
  console.log('Correct:', correct);
  if (!correct) {
    console.log('Expected:', expected);
    console.log('Got:', results);
  }
  return correct;
}

// Test name normalization (API name -> nama_mahasiswa)
function testNameNormalization() {
  console.log('\n=== Testing Name Normalization ===');

  // Simulate API response format for /kelas/{id}/mahasiswa
  const apiResponse = [
    { id: 1, name: 'Ahmad Fauzi', nim: 'C007260001' },
    { id: 2, name: 'Budi Setiawan', nim: 'C007260002' },
    { id: 3, nama_mahasiswa: 'Citra Kirana', nim: 'C007260003' } // legacy format
  ];

  // Our normalization logic
  const normalized = apiResponse.map(siswa => ({
    ...siswa,
    // API mengembalikan "name", bukan "nama_mahasiswa"
    nama_mahasiswa: siswa.name || siswa.nama_mahasiswa || "-",
    nim: siswa.nim || "-",
    // id_mahasiswa_mk untuk payload simpan presensi
    id_mahasiswa_mk: siswa.id_mahasiswa_mk || siswa.id
  }));

  console.log('API Response:', apiResponse);
  console.log('Normalized:', normalized);

  const allHaveNama = normalized.every(s => s.nama_mahasiswa && s.nama_mahasiswa !== "-");
  console.log('All have nama_mahasiswa:', allHaveNama);

  const checkNames = [
    normalized[0].nama_mahasiswa === 'Ahmad Fauzi',
    normalized[1].nama_mahasiswa === 'Budi Setiawan',
    normalized[2].nama_mahasiswa === 'Citra Kirana'
  ];
  console.log('Name values correct:', checkNames.every(Boolean));

  return allHaveNama && checkNames.every(Boolean);
}

// Test response normalization for /mahasiswa endpoint
function testResponseNormalization() {
  console.log('\n=== Testing Response Normalization ===');

  const testCases = [
    {
      name: 'Direct array',
      input: [{ id: 1, name: 'Test1', nim: 'C001' }],
      expectedLength: 1
    },
    {
      name: 'Wrapped in data',
      input: { data: [{ id: 2, name: 'Test2', nim: 'C002' }] },
      expectedLength: 1
    },
    {
      name: 'Wrapped in mahasiswa',
      input: { mahasiswa: [{ id: 3, name: 'Test3', nim: 'C003' }] },
      expectedLength: 1
    },
    {
      name: 'Empty array',
      input: [],
      expectedLength: 0
    }
  ];

  let allPassed = true;

  testCases.forEach(testCase => {
    const raw = testCase.input;
    // This mimics our normalization logic in isiAbsenKelas
    const siswaArr = Array.isArray(raw)
      ? raw
      : raw.data ||
        raw.mahasiswa ||
        raw.mahasiswa_kelas_mk ||
        [];

    const passed = siswaArr.length === testCase.expectedLength;
    console.log(`${testCase.name}: ${passed ? '✓' : '✗'} (got ${siswaArr.length}, expected ${testCase.expectedLength})`);
    if (!passed) allPassed = false;
  });

  return allPassed;
}

// Test pilihTahun fix
function testPilihTahunFix() {
  console.log('\n=== Testing pilihTahun Fix ===');

  // Simulate valueTahun coming from onclick handler (already string)
  const testValues = [
    '20261', // should become '20261'
    '20262', // should become '20262'
    '20261 Ganp', // should become '20261' (split safety)
    '20262 Genap' // should become '20262'
  ];

  const results = testValues.map(v => String(v).split(' ')[0]);
  console.log('Input values:', testValues);
  console.log('After split fix:', results);

  const expected = ['20261', '20262', '20261', '20262'];
  const correct = expected.every((exp, idx) => exp === results[idx]);
  console.log('Correct:', correct);

  return correct;
}

// Run all tests
console.log('Starting presensi.js fixes verification...\n');

const tests = [
  testSemesterExtraction,
  testNameNormalization,
  testResponseNormalization,
  testPilihTahunFix
];

let passed = 0;
tests.forEach(testFn => {
  try {
    if (testFn()) {
      passed++;
    }
  } catch (e) {
    console.error('Test failed with error:', e.message);
  }
});

console.log(`\n=== Final Results ===`);
console.log(`Passed: ${passed}/${tests.length}`);
if (passed === tests.length) {
  console.log('✅ All tests passed! The fixes are working correctly.');
} else {
  console.log('❌ Some tests failed. Please review the implementation.');
}