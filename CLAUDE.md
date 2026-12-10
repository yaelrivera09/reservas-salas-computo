# Reglas del proyecto

- Stack: Node.js + Express + Prisma + SQLite (backend/), React + Vite + TypeScript (frontend/).
- **Nunca push directo a `main`**: una rama por funcionalidad (`feat/*`, `chore/*`, `docs/*`) y PR con squash.
- Commits en formato Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `test:`).
- Validar entradas con Zod. Fechas en UTC; intervalos de reserva semiabiertos `[inicio, fin)`.
- Cada funcionalidad nueva lleva tests (Vitest + Supertest), sobre todo el solapamiento de reservas.
- Registrar prompts clave y correcciones en `docs/ia-prompts.md`.
- Antes de abrir PR: `npm run lint`, `npm run build`, `npm test`.
