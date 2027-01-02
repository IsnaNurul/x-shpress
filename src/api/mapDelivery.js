import { erpFileUrl } from "./erpClient";

const STATUS_FROM_ERP = {
  Pending: "pending",
  Ditugaskan: "ditugaskan",
  "Dalam Perjalanan": "dalam_perjalanan",
  Terkirim: "terkirim",
  Gagal: "gagal",
};

const STATUS_TO_ERP = Object.fromEntries(Object.entries(STATUS_FROM_ERP).map(([k, v]) => [v, k]));

export function statusToErp(status) {
  return STATUS_TO_ERP[status] || "Pending";
}

function toMillis(dt) {
  if (!dt) return null;
  const iso = dt.includes("T") ? dt : dt.replace(" ", "T");
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

// Kebalikan toMillis() -- dipakai utk kirim Datetime field balik ke ERP (format Frappe: "YYYY-MM-DD HH:MM:SS").
export function toErpDatetime(ms) {
  if (!ms) return null;
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// Tentuin URL Maps yg dipakai tombol "Buka di Maps"/"Lihat Lokasi" -- diutamakan link Maps manual
// (delivery_maps_link, diisi admin/dispatcher) kalau ada, baru jatuh balik ke koordinat
// lat/long kalau link-nya kosong. Null kalau dua-duanya kosong -> tombol disembunyiin pemanggil.
export function getMapsUrl(item) {
  if (item.mapsLink) return item.mapsLink;
  if (item.latitude && item.longitude) return `https://www.google.com/maps?q=${item.latitude},${item.longitude}`;
  return null;
}

// Mapping doc "Delivery Request" (ERPNext) -> bentuk data pengiriman yang dipakai mobile.
// Field departed_at/delivered_at/failed_at/km_arrival/proof_of_delivery/failure_reason BELUM
// ada di ERP (belum ditambahkan admin) -> akan selalu null dari ERP, mobile tetap simpan
// progres ini secara lokal sampai field-nya tersedia.
export function mapErpToDelivery(doc) {
  const dateIso = (doc.creation || "").slice(0, 10);
  return {
    id: doc.name,
    date: dateIso,
    // Fallback buat nentuin "kapan gagal" di HomeScreen.js (statistik Hari Ini) -- failed_at
    // belum ada di ERP (selalu null, lihat catatan di atas), jadi dipakai `modified` (field
    // bawaan Frappe, selalu ada): krn "Gagal" status final yg biasanya diset sekali & nggak
    // disentuh lagi, timestamp terakhir diubah itu kurang lebih = kapan ditandai gagal.
    modifiedAt: toMillis(doc.modified) || null,
    penerima: doc.customer_name || "-",
    // Nama orang yang BENERAN nerima barangnya di alamat (diisi outlet pas bikin pengiriman) --
    // beda dari `penerima` di atas yg otomatis ikut nama member/customer Sales Order/Invoice,
    // kadang beda kalau yg nerima tetangga/keluarga (lihat patches/add_delivery_request_nama_penerima_field.py).
    // Kosong utk Antar Outlet (nggak wajib/nggak relevan).
    namaPenerima: doc.nama_penerima || null,
    contactNumber: doc.phone || null,
    alamat: doc.address_street || "-",
    landmark: doc.address_landmark || null,
    outlet: doc.outlet || null,
    vehicleType: doc.vehicle_type || null, // MOTOR | MOBIL -> dari ERP, dipakai utk saran kendaraan
    vehiclePlat: doc.vehicle || null, // Link ke doctype Vehicle (Custom Field) -> name-nya = plat nomor, diisi dispatcher/admin
    deliveryType: doc.delivery_type || null, // Sales | Sales Invoice | Antar Outlet -> dari ERP, label tampilan lihat deliveryTypeLabel()
    pickupKm: doc.pickup_km || null, // KM checkpoint "Transit/Ambil Barang di Outlet" -> field ERP sungguhan
    catatan: doc.notes || "",
    status: STATUS_FROM_ERP[doc.delivery_status] || "pending",
    // Pembeda pesanan yg otomatis masuk dari app customer (konsumen pesan sendiri lewat app,
    // langsung ke-assign driver tanpa dispatcher) vs yg dibuat manual sama dispatcher/admin di ERP.
    // Dipakai buat nentuin "Ditugaskan" ini harus mampir dulu ke "Pesanan Tersedia" (nunggu driver
    // tap "Kirim Pesanan") atau langsung masuk "Tugas Saya" (dispatcher udah assign manual = udah
    // dikonfirmasi orang, nggak perlu approval tambahan dari driver).
    consumerApps: !!doc.custom_consumer_apps,
    assignedAt: toMillis(doc.creation),
    noResi: doc.name,
    customerCategory: doc.customer_category || null,
    paymentMethod: doc.payment_method || null,
    totalHarga: doc.total_price || null,
    // Berlaku di SEMUA metode pembayaran (bukan cuma COD) -- biar kasus bayar sebagian (cash/
    // transfer di toko, sisanya ditagih belakangan) jelas kelihatan apapun metodenya. `?? null`
    // (bukan `|| null`) krn 0 itu nilai valid & berarti (udah lunas/belum ada yg dibayar sama
    // sekali), beda dari "belum ke-migrate di server". Lihat
    // patches/add_delivery_request_payment_fields.py.
    amountPaid: doc.amount_paid ?? null,
    remainingPayment: doc.remaining_payment ?? null,
    itemName: doc.product_purchased || null,
    qty: doc.product_qty || null,
    productPhoto: erpFileUrl(doc.product_photo),
    rtRw: doc.rt_rw || null,
    desa: doc.village || null,
    district: doc.district || null,
    distanceNormal: doc.distance_normal || null,
    distanceExtra: doc.distance_extra || null,
    itemLocationNote: doc.item_location_note || null,
    latitude: doc.delivery_latitude || null,
    longitude: doc.delivery_longitude || null,
    mapsLink: doc.delivery_maps_link || null,
    needHelper: doc.need_helper === "Ya",
    jumlahHelper: doc.jumlah_helper || null,
    namaHelper: doc.nama_helper || null,
    // Default dianggap SUDAH disetor kecuali field-nya eksplisit "Belum" -- biar nggak keblokir
    // salah pas transisi migrasi (field belum ke-migrate -> doc.cod_settled undefined), dan
    // histori lama yg belum ke-backfill tetap aman nggak nge-block siapa pun.
    codSettled: doc.cod_settled !== "Belum",
    departedAt: toMillis(doc.departed_at),
    kmArrival: doc.end_km || null, // KM checkpoint "Selesai"/"Gagal" -> field ERP sungguhan (end_km)
    proofPhoto: erpFileUrl(doc.proof_of_delivery),
    deliveredAt: toMillis(doc.delivered_at),
    failureReason: doc.failure_reason || null,
    failedAt: toMillis(doc.failed_at),
  };
}
