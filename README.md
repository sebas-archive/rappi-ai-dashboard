# Rappi Store Intelligence

Prueba **Rappi Makers 2026**: dashboard de disponibilidad histórica de tiendas (online/offline) con un chatbot semántico que responde preguntas sobre los mismos datos.

## Funcionalidades

- **Dashboard** con KPIs, series de tiempo, distribución horaria, episodios de caída y tablas, con filtros globales.
- **Dashboards de widgets** configurables (arrastrar/redimensionar, catálogo de visualizaciones, exportación).
- **Chatbot lateral** que responde con el resumen estadístico real del dataset. Si hay una `DEEPSEEK_API_KEY`, usa DeepSeek; si no, usa un motor determinístico local.
- Notificaciones, preferencias, importación (validación) de CSV y panel de estado del sistema.

## Tecnologías

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind CSS 4 · Recharts · Framer Motion · react-grid-layout · Zod · Papaparse · Vitest · ESLint.

## Requisitos

- Node.js 20.9 o superior y npm.
- Python 3 con pandas (solo para regenerar los análisis en `docs/analysis`; opcional).

## Ejecutar en local

```bash
git clone <url-del-repo>
cd rappi-ai-dashboard
npm install
cp .env.example .env.local      # opcional: añade DEEPSEEK_API_KEY
npm run dev                      # http://localhost:3000
```

Sin `DEEPSEEK_API_KEY` todo funciona; el chatbot usa el motor local.

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Build de producción |
| `npm start` | Sirve el build |
| `npm run lint` | ESLint |
| `npm test` | Pruebas (Vitest) |

## Datos

- `data/` contiene los 201 CSV originales (`synthetic_monitoring_visible_stores`, cadencia 10 s, hora America/Bogota).
- `lib/data/availability.json` es la serie compacta que consume la app. Se regenera con:

  ```bash
  node scripts/build-data.mjs [directorio_csv]   # por defecto ./data o $DATA_DIR
  ```
- `docs/analysis/` documenta el esquema, las métricas y el contexto del chatbot, con scripts Python reproducibles (`python3 docs/analysis/scripts/01_parse.py`).

## Recursos de marca

En `public/brand/` (logo, icono, paleta, referencias). Procedencia y estado en `public/brand/README.md`: **no son recursos oficiales verificados**; reemplázalos por los oficiales manteniendo el nombre de archivo.

## Despliegue

Compatible con Vercel. Configura `DEEPSEEK_API_KEY` en las variables de entorno del proyecto (opcional).
