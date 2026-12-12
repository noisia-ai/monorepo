# AGENTS.md — packages/query-engine

R19 mantiene el motor en develop. Lee AGENTS raíz y los documentos 78–80. Revisa la superficie exportada en `src/index.ts`, sus consumidores en Studio, db y workers y los comandos del paquete. Las lentes de experimentos anteriores son antecedentes.

- **Ruta de etiquetado:** la de ADR 015. Vectores Voyage, luego BERTopic guiado, luego Claude sólo por grupo (sobre una muestra), luego JEV como clasificador por mención. **No uses Claude por mención ni pongas la precisión de 90% como requisito. Escucha no exige cita literal; la evidencia de T&B se rige por R16.**
- **Separación R16:** Signal sirve la Escucha genérica configurada en Brand OS; las metodologías son Estudios versionados sobre el mismo corpus. No hay preguntas metodológicas fijas en workers. Sólo Sonnet 4.6 para juicio, sin puertas humanas intermedias; las ediciones posteriores del humano prevalecen. En T&B, R16 exige evidencia literal verificada para capas y verbatims, sin convertirla en requisito de pertenencia temática ni en Claude por mención.

- SQL y código producen las métricas deterministas. Separa propuesta, clasificación, agregación y presentación. Respeta selecciones humanas posteriores y el alcance de la organización y marca.
- Comprueba las definiciones de umbrales existentes antes de introducir otros. Prueba casos límite, entradas mal formadas y recuperación por lotes. Usa proveedores sintéticos y topes con recibo. El costo nunca decide si se mide la calidad.
- Califica columnas de subconsultas Drizzle. `corpus_entities` usa `status`. Conserva el contrato de datos con db y los lectores de R19.
- Valida con `corepack pnpm --filter @noisia/query-engine test` y typecheck. No lances pasadas reales al verificar un cambio.
