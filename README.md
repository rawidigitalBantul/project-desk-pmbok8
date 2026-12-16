# Project Desk — PMBOK 8

Dashboard multiuser untuk WBS/Gantt, Kanban, Scrum sprint, phase gate, risk register, PIR, dan kurva S.

Frontend statis memakai Supabase magic link, PostgreSQL, dan Row Level Security. Schema dipisahkan dengan awalan pd_ di project Supabase rute-jepang. Role: Owner/PM, Product Owner, Sponsor, anggota tim, dan Viewer.

Sajikan folder ini lewat hosting HTTPS. Tambahkan URL hosting ke Supabase Authentication Site URL dan Redirect URLs. Login magic link tidak berjalan baik dari file://.

Frontend hanya menggunakan publishable key. Jangan tambahkan service_role key ke frontend atau repo. Lihat README lokal untuk langkah konfigurasi lebih lanjut.
