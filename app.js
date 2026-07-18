const express = require('express');
const mysql = require('mysql2');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const bodyParser = require('body-parser');
const path = require('path');

const app = express();

// Hubungkan ke Database MySQL
const db = mysql.createConnection({
    host: 'localhost',
    user: 'root', // Sesuaikan username database Anda
    password: '', // Sesuaikan password database Anda jika ada
    database: 'padel_db'
});

db.connect((err) => {
    if (err) {
        console.error('Gagal terhubung ke database:', err.message);
        return;
    }
    console.log('Sukses terhubung ke database MySQL (padel_db).');
});

// Setup View Engine & Middleware

// Ganti bagian app.set('view engine') lama dengan kode ini:
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(bodyParser.urlencoded({ extended: true }));
app.use(session({
    secret: 'padelace_secret_key_123',
    resave: false,
    saveUninitialized: true
}));

// Middleware Global untuk passing data session user ke template views (EJS)
app.use((req, res, next) => {
    res.locals.user = req.session.user || null;
    next();
});

// Middleware Proteksi Rute Pengguna biasa
const isUser = (req, res, next) => {
    if (req.session.user) return next();
    res.redirect('/login');
};

// Middleware Proteksi Rute Khusus Admin
const isAdmin = (req, res, next) => {
    if (req.session.user && req.session.user.role === 'admin') return next();
    res.status(403).send('Akses Ditolak: Halaman ini hanya untuk Administrator.');
};


// --- AUTHENTICATION ROUTES ---

// Register
app.get('/register', (req, res) => res.render('register', { error: null }));
app.post('/register', async (req, res) => {
    const { name, email, password } = req.body;
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        db.query('INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, "user")', [name, email, hashedPassword], (err) => {
            if (err) return res.render('register', { error: 'Email sudah terdaftar!' });
            res.redirect('/login');
        });
    } catch (e) {
        res.status(500).send('Terjadi kesalahan server.');
    }
});

// Login
app.get('/login', (req, res) => res.render('login', { error: null }));
app.post('/login', (req, res) => {
    const { email, password } = req.body;
    db.query('SELECT * FROM users WHERE email = ?', [email], async (err, results) => {
        if (err) throw err;
        if (results.length === 0 || !(await bcrypt.compare(password, results[0].password))) {
            return res.render('login', { error: 'Email atau password salah!' });
        }
        req.session.user = results[0];
        res.redirect('/');
    });
});

// Logout
app.get('/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/');
});


// --- USER APP ROUTES ---

// Home: Menampilkan seluruh Lapangan Padel (READ)
app.get('/', (req, res) => {
    db.query('SELECT * FROM courts', (err, results) => {
        if (err) throw err;
        res.render('index', { courts: results });
    });
});

// Booking: Proses Reservasi Lapangan (CREATE Booking & Show Success)
// Booking: Proses Reservasi Lapangan (CREATE Booking & Show Success)
// Booking: Proses Reservasi Lapangan dengan Biaya Tambahan
app.post('/book', isUser, (req, res) => {
    let { court_id, booking_date, start_time, duration, addon_raket, addon_sepatu, addon_bola } = req.body;
    const user_id = req.session.user.id;
    const user_name = req.session.user.name;

    if (start_time && start_time.length === 5) {
        start_time = start_time + ':00';
    }

    // Hitung Biaya Tambahan Berdasarkan Centangan User
    const biayaRaket = addon_raket ? parseInt(addon_raket) * parseInt(duration) : 0; // Per jam
    const biayaSepatu = addon_sepatu ? parseInt(addon_sepatu) : 0; // Per sesi
    const biayaBola = addon_bola ? parseInt(addon_bola) : 0; // Per tabung
    const totalAddons = biayaRaket + biayaSepatu + biayaBola;

    // 1. Simpan data pesanan utama ke database
    db.query('INSERT INTO bookings (user_id, court_id, booking_date, start_time, duration) VALUES (?, ?, ?, ?, ?)', 
    [user_id, court_id, booking_date, start_time, duration], (err, result) => {
        if (err) {
            console.error("❌ DATABASE ERROR:", err.message);
            return res.status(500).send("Gagal menyimpan data ke database.");
        }
        
        // 2. Ambil informasi detail lapangan untuk nota konfirmasi
        db.query('SELECT * FROM courts WHERE id = ?', [court_id], (err, courtResults) => {
            if (err) {
                console.error("❌ DATABASE ERROR (SELECT):", err.message);
                return res.status(500).send("Gagal mengambil rincian data lapangan.");
            }
            
            const court = courtResults[0];
            const biayaLapangan = court.price_per_hour * parseInt(duration);
            const grandTotal = biayaLapangan + totalAddons;
            
            // Format Hari dan Tanggal
            const dateObj = new Date(booking_date);
            const namaHari = dateObj.toLocaleDateString('id-ID', { weekday: 'long' });
            const detailTanggal = dateObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

            // 3. Tampilkan halaman sukses bawa serta rincian add-ons
            res.render('booking-success', {
                nama_pemesan: user_name,
                paket_padel: court.court_name,
                harga_per_jam: court.price_per_hour,
                jam_mulai: start_time,
                durasi: duration,
                hari: namaHari,
                tanggal_lengkap: detailTanggal,
                biaya_lapangan: biayaLapangan,
                biaya_raket: biayaRaket,
                biaya_sepatu: biayaSepatu,
                biaya_bola: biayaBola,
                grand_total: grandTotal
            });
        });
    });
});

// Riwayat Booking User (READ Booking)
app.get('/my-bookings', isUser, (req, res) => {
    const queryStr = `
        SELECT bookings.*, courts.court_name, courts.price_per_hour 
        FROM bookings 
        JOIN courts ON bookings.court_id = courts.id 
        WHERE bookings.user_id = ?
        ORDER BY bookings.id DESC`;
        
    db.query(queryStr, [req.session.user.id], (err, results) => {
        if (err) throw err;
        res.render('my-bookings', { bookings: results });
    });
});


// --- ADMIN MANAGEMENT ROUTES (CRUD COURTS) ---

// Dasbor Manajemen Admin (READ Lapangan)
app.get('/admin', isAdmin, (req, res) => {
    db.query('SELECT * FROM courts', (err, results) => {
        if (err) throw err;
        res.render('admin', { courts: results });
    });
});

// Admin: Tambah Lapangan (CREATE Court)
app.post('/admin/court/add', isAdmin, (req, res) => {
    const { court_name, price_per_hour, description } = req.body;
    db.query('INSERT INTO courts (court_name, price_per_hour, description) VALUES (?, ?, ?)', 
    [court_name, price_per_hour, description], (err) => {
        if (err) throw err;
        res.redirect('/admin');
    });
});

// Admin: Hapus Lapangan (DELETE Court)
app.post('/admin/court/delete/:id', isAdmin, (req, res) => {
    db.query('DELETE FROM courts WHERE id = ?', [req.params.id], (err) => {
        if (err) throw err;
        res.redirect('/admin');
    });
});


// Jalankan Server Aplikasi
const PORT = 3000;
app.listen(PORT, () => {
    console.log(`Aplikasi PadelAce berjalan aktif di: http://localhost:${PORT}`);
});