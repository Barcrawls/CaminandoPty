# Caminando PTY · Up Walking Tour

Web app del recorrido a pie por Bella Vista Viejo y La Exposición (Panamá), de Dylan Figueroa.

- `/` — mapa del turista: GPS, paradas que se desbloquean al llegar, globos e historias.
- `/admin` — panel de Dylan: mostrar u ocultar paradas, cambiar el orden, editar textos y subir fotos.
- `/?demo` — modo de prueba: simula la caminata sin GPS.

Datos en Supabase (tablas `stops`, `route`, `admins`; fotos en el bucket `fotos`). Mapa base de OpenStreetMap vía OpenFreeMap.

Variables de entorno: `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
