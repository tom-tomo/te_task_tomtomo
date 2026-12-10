# KLA6: komponen pihak ketiga

KLA6 memakai dan, untuk paket Windows offline, ikut menyertakan komponen open source berikut.
Setiap komponen tetap tunduk pada lisensinya masing-masing. Teks lisensi lengkap ada di situs atau
repository sumbernya (tautan di bawah). Untuk paket Python, teks lisensi juga terpasang di
`.venv\Lib\site-packages\<paket>-<versi>.dist-info\` setelah instalasi.

## 1. Program yang disertakan di paket offline

| Komponen | Versi | Lisensi | Sumber |
|---|---|---|---|
| **k6** (`bin\k6.exe`) | v2.4.0 | GNU Affero General Public License v3.0 (AGPL-3.0) | https://github.com/grafana/k6 |
| Python (installer `python-3.13.17-amd64.exe`) | 3.13.17 | Python Software Foundation License | https://www.python.org/downloads/source/ |

**Catatan k6 (AGPL-3.0).** `k6.exe` disertakan tanpa perubahan, sebagai salinan biner resmi dari Grafana Labs.
KLA6 menjalankan k6 sebagai program terpisah (proses sendiri), tidak di-link dan tidak dimodifikasi.
Kode sumber k6 versi ini tersedia di https://github.com/grafana/k6/tree/v2.4.0 , dan teks lisensinya di
https://github.com/grafana/k6/blob/v2.4.0/LICENSE.md . Pada instalasi macOS/Linux, k6 dipasang terpisah oleh pengguna.

## 2. Paket Python (`wheels\`, dipasang oleh `setup.ps1` / `setup.sh`)

| Paket | Lisensi | Sumber |
|---|---|---|
| Flask | BSD-3-Clause | https://github.com/pallets/flask |
| Werkzeug | BSD-3-Clause | https://github.com/pallets/werkzeug |
| Jinja2 | BSD-3-Clause | https://github.com/pallets/jinja |
| MarkupSafe | BSD-3-Clause | https://github.com/pallets/markupsafe |
| itsdangerous | BSD-3-Clause | https://github.com/pallets/itsdangerous |
| click | BSD-3-Clause | https://github.com/pallets/click |
| blinker | MIT | https://github.com/pallets-eco/blinker |
| colorama (Windows) | BSD-3-Clause | https://github.com/tartley/colorama |
| PyYAML | MIT | https://github.com/yaml/pyyaml |
| psutil | BSD-3-Clause | https://github.com/giampaolo/psutil |
| cheroot | BSD-3-Clause | https://github.com/cherrypy/cheroot |
| jaraco.functools | MIT | https://github.com/jaraco/jaraco.functools |
| more-itertools | MIT | https://github.com/more-itertools/more-itertools |
| cryptography | Apache-2.0 atau BSD-3-Clause (pilih salah satu) | https://github.com/pyca/cryptography |
| cffi | MIT-0 | https://github.com/python-cffi/cffi |
| pycparser | BSD-3-Clause | https://github.com/eliben/pycparser |

## 3. Kompatibilitas dengan Postman dan pustaka JavaScript

- Runtime script KLA6 (`k6studio/runtime.js`) adalah **implementasi sendiri** dari API script Postman
  (`pm.*`, `postman.*`), serta subset API `crypto-js` dan `moment`, supaya script di collection Postman bisa
  dijalankan. File ini tidak berisi kode dari Postman, crypto-js, atau moment.
- Importer membaca format file Postman Collection v2.x, OpenAPI/Swagger, Insomnia, Apidog, HAR, dan cURL.
  Format-format tersebut adalah spesifikasi terbuka.
- *Postman* adalah merek dagang Postman, Inc. *k6* dan *Grafana* adalah merek dagang Grafana Labs.
  KLA6 tidak berafiliasi dengan dan tidak didukung oleh pemilik merek tersebut. Nama-nama itu disebut hanya untuk
  menjelaskan kompatibilitas.
