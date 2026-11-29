# EGS — Control de Viajes (Web + Backend API + App Móvil)

Plataforma corporativa completa para registrar, auditar, aprobar y reembolsar viajes de trabajadores (Uber, Didi y otros).

## Estructura del Proyecto

- **Panel Web (`/`)**: Aplicación web responsiva con Modo Oscuro Ejecutivo / Claro Corporativo, dashboard con gráficas, cola de aprobaciones, perfiles, reportes semanales (CSV / impresión) y comprobantes PDF.
- **Backend API (`/backend`)**: Servidor Node.js + Express + SQLite (`node:sqlite`), autenticación JWT, contraseñas encriptadas (`bcryptjs`), carga de evidencias (`multer`) y flujo de aprobación (`pending`, `approved`, `rejected`).
- **App Móvil (`/mobile`)**: Aplicación nativa en React Native + Expo (Android e iOS) con cámara/galería para recibos, vista previa del tope corporativo y cola móvil de aprobaciones para administradores.

---

## 1. Iniciar Backend + Panel Web

```bash
cd backend
npm install
npm start
```

- Panel Web + API disponibles en: `http://localhost:4000`
- Health check: `http://localhost:4000/api/health`

### Credenciales iniciales (datos demo)
- **Administrador:** PIN `1234`
- **Colaboradores demo:** `EMP-001` a `EMP-006`, contraseña `pass123`

---

## 2. Iniciar la App Móvil (Expo)

```bash
cd mobile
npm install
npx expo start
```

1. Instala **Expo Go** en tu teléfono Android o iOS.
2. Escanea el código QR que aparece en la terminal.
3. En la pantalla de login de la app, pulsa el botón **Servidor** (arriba) y escribe la IP Wi-Fi de tu PC (por ejemplo: `http://192.168.1.50:4000`).
4. Pulsa **Probar y Guardar** e inicia sesión como Colaborador o Administrador.

---

## Endpoints Principales de la API

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/health` | Estado del servidor |
| `POST` | `/api/auth/login` | Login de Admin (PIN) o Trabajador (ID + contraseña) |
| `GET` | `/api/auth/me` | Perfil autenticado actual |
| `GET/POST/PUT/DELETE` | `/api/workers` | Gestión de trabajadores (Admin) |
| `GET/POST/PUT/DELETE` | `/api/trips` | CRUD de viajes (acepta JSON o `multipart/form-data` con foto) |
| `PATCH` | `/api/trips/:id/status` | Aprobar o rechazar un viaje con motivo (Admin) |
| `GET/PUT` | `/api/settings` | Tope de reembolso y ubicaciones |
| `GET` | `/api/reports/summary` | KPIs y conteos para Dashboard y App Móvil |
| `GET` | `/api/reports/csv` | Exportación CSV oficial (Admin) |
